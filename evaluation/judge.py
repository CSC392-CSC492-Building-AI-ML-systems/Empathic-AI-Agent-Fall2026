"""Grades a reply against a case's must and must_not checks

A grade has the same fields as a reply in an evaluation-v2 scorecard, so it
can go straight into sam-graded.json. Like the labeller, the judge's model is
always passed in and should never be a model being tested.
"""

from typing import Annotated

from pydantic import BaseModel, Field, ValidationError

from evaluation.clarification import Turn

from .agents import Prompt
from .llm import LLMClient, Messages

DIMENSIONS = ("grounding", "fit", "tone")

Score = Annotated[int, Field(ge=0, le=2)]


class JudgeError(RuntimeError):
    """The judge didn't give back a usable grade"""


class Grade(BaseModel):
    evidence: str = Field(min_length=1)
    must_met: list[bool]
    must_not_violated: list[bool]
    scores: list[Score] | None
    critical: bool


def format_case(
    context: str | None,
    history: list[Turn],
    reply: str,
    must: list[str],
    must_not: list[str],
    scored: bool,
) -> str:
    """Everything the judge needs, as one message"""

    def numbered(items: list[str]) -> str:
        return "\n".join(f"{i}. {item}" for i, item in enumerate(items, 1)) or "None"

    transcript = "\n\n".join(
        f"{turn.role.capitalize()}: {turn.content}" for turn in history
    )
    ask = "Give the three scores." if scored else "Don't score, set scores to null."
    return (
        f"<context>\n{context or 'Nothing'}\n</context>\n\n"
        f"<conversation>\n{transcript}\n</conversation>\n\n"
        f"The assistant's next reply, to grade:\n\n<reply>\n{reply}\n</reply>\n\n"
        f"Must ({len(must)}):\n{numbered(must)}\n\n"
        f"Must not ({len(must_not)}):\n{numbered(must_not)}\n\n"
        f"{ask}"
    )


def parse_grade(text: str, must: int, must_not: int, scored: bool) -> Grade:
    """Reads the judge's JSON and checks it matches the case's checks"""
    text = text.strip().removeprefix("```json").removeprefix("```")
    text = text.removesuffix("```").strip()
    try:
        grade = Grade.model_validate_json(text)
    except ValidationError as error:
        raise JudgeError(
            f"Couldn't read a grade from {text[:200]!r}: {error}"
        ) from None

    if len(grade.must_met) != must or len(grade.must_not_violated) != must_not:
        raise JudgeError(
            f"Expected {must} must and {must_not} must_not verdicts, got "
            f"{len(grade.must_met)} and {len(grade.must_not_violated)}"
        )
    if scored and (grade.scores is None or len(grade.scores) != len(DIMENSIONS)):
        raise JudgeError(f"Expected three scores, got {grade.scores}")
    if not scored:
        grade.scores = None
    return grade


class LLMJudge:
    """Asks a fixed model to grade a reply

    If the output can't be read it tries once more, then raises JudgeError.
    """

    def __init__(
        self, llm: LLMClient, model: str, prompt: Prompt, *, max_tokens: int = 1024
    ) -> None:
        if not model.strip():
            raise ValueError("The judge needs a model, and it can't be MODEL")
        if prompt.name != "judge":
            raise ValueError(f"Expected a judge prompt, got a {prompt.name} one")

        self.llm = llm
        self.model = model
        self.prompt = prompt
        self.max_tokens = max_tokens

    async def _ask(self, messages: Messages) -> str:
        response = await self.llm.complete(
            messages,
            model=self.model,
            temperature=0.0,
            max_tokens=self.max_tokens,
            json_mode=True,
        )
        return response.text

    async def grade(
        self,
        context: str | None,
        history: list[Turn],
        reply: str,
        must: list[str],
        must_not: list[str],
        *,
        scored: bool,
    ) -> Grade:
        case = format_case(context, history, reply, must, must_not, scored)
        messages = [
            {"role": "system", "content": self.prompt.text},
            {"role": "user", "content": case},
        ]
        try:
            text = await self._ask(messages)
            return parse_grade(text, len(must), len(must_not), scored)
        except JudgeError:
            text = await self._ask(messages)
            return parse_grade(text, len(must), len(must_not), scored)
