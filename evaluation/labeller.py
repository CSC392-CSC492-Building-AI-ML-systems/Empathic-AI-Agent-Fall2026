"""Labels a plain text reply as a clarifying question or an answer

The rules are in prompts/labeller_<version>.md and follow the mixed replies
rule in dataset/README.md. The labeller's model is always passed in, so it
never falls back to MODEL in .env, which is the model being tested.
"""

import json

from pydantic import BaseModel

from evaluation.clarification import Kind, Turn

from .agents import LabellerInfo, Prompt
from .llm import LLMClient, Messages


class LabelError(RuntimeError):
    """The labeller didn't give back a usable label"""


class Label(BaseModel):
    kind: Kind
    reason: str


def format_conversation(history: list[Turn], reply: str) -> str:
    """The conversation and reply as one message, so the labeller doesn't join in"""
    transcript = "\n\n".join(
        f"{turn.role.capitalize()}: {turn.content}" for turn in history
    )
    return (
        f"<conversation>\n{transcript}\n</conversation>\n\n"
        f"The assistant's next reply, to label:\n\n<reply>\n{reply}\n</reply>"
    )


def parse_label(text: str) -> Label:
    """Reads the labeller's JSON, even if it's wrapped in a code fence"""
    text = text.strip().removeprefix("```json").removeprefix("```")
    text = text.removesuffix("```").strip()
    try:
        data = json.loads(text)
        kind = data["kind"].strip().lower()
    except (ValueError, TypeError, KeyError, AttributeError):
        raise LabelError(f"Couldn't read a kind from {text[:200]!r}") from None
    if kind not in ("clarify", "answer"):
        raise LabelError(f"kind should be clarify or answer, got {kind!r}")
    return Label(kind=kind, reason=str(data.get("reason", "")).strip())


class LLMLabeller:
    """Asks a fixed model whether a reply asks or answers

    If the output can't be read it tries once more, then raises LabelError.
    """

    def __init__(
        self, llm: LLMClient, model: str, prompt: Prompt, *, max_tokens: int = 512
    ) -> None:
        if not model.strip():
            raise ValueError("The labeller needs a model, and it can't be MODEL")
        if prompt.name != "labeller":
            raise ValueError(f"Expected a labeller prompt, got a {prompt.name} one")

        self.llm = llm
        self.model = model
        self.prompt = prompt
        self.max_tokens = max_tokens
        self.info = LabellerInfo(prompt_version=prompt.version, model=model)

    def build_messages(self, history: list[Turn], reply: str) -> Messages:
        return [
            {"role": "system", "content": self.prompt.text},
            {"role": "user", "content": format_conversation(history, reply)},
        ]

    async def _ask(self, messages: Messages) -> str:
        response = await self.llm.complete(
            messages,
            model=self.model,
            temperature=0.0,
            max_tokens=self.max_tokens,
            json_mode=True,
        )
        return response.text

    async def label_with_reason(self, history: list[Turn], reply: str) -> Label:
        messages = self.build_messages(history, reply)
        try:
            return parse_label(await self._ask(messages))
        except LabelError:
            return parse_label(await self._ask(messages))

    async def label(self, history: list[Turn], reply: str) -> Kind:
        return (await self.label_with_reason(history, reply)).kind
