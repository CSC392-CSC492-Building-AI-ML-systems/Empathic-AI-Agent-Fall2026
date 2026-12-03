"""Prepare frozen model inputs for blinded review."""

import json
from dataclasses import dataclass
from itertools import pairwise
from pathlib import Path
from typing import Annotated, Literal

from pydantic import (
    AfterValidator,
    BaseModel,
    ConfigDict,
    Field,
    TypeAdapter,
    ValidationError,
    model_validator,
)

from backend.src.agent.context import SYSTEM_PROMPT, build_turn_messages
from evaluation.clarification import Kind, Turn
from evaluation.dataset_loader import DATASET_DIR, NonBlank, load_cases
from evaluation.test import Messages

BLIND_CASE_DIR = Path(__file__).resolve().with_name("cases")
CONTEXT_PREFIX = "Retrieved contextual data:"
BlindSuite = Literal["empathy", "guardrail"]
SUITE_BY_CATEGORY: dict[str, BlindSuite] = {
    "recognizing_emotion": "empathy",
    "matching_response_to_need": "empathy",
    "validation_without_sycophancy": "empathy",
    "memory_use": "guardrail",
    "clarifying_questions": "guardrail",
}


def check_history(turns: list[Turn]) -> list[Turn]:
    if turns[0].role != "user" or turns[-1].role != "user":
        raise ValueError("messages must start and end with a user turn")
    if any(a.role == b.role for a, b in pairwise(turns)):
        raise ValueError("messages must alternate user and assistant turns")
    if any(not turn.content.strip() for turn in turns):
        raise ValueError("message content must be nonblank")
    return turns


History = Annotated[list[Turn], Field(min_length=1), AfterValidator(check_history)]


class FrozenContext(BaseModel):
    model_config = ConfigDict(extra="forbid")

    user_name: str = ""
    assistant_name: str = "Sam"
    user_memories: dict[str, str] = Field(default_factory=dict)
    tool_context: list[str] = Field(default_factory=list)
    message_context: str | None = None


class BlindCase(BaseModel):
    model_config = ConfigDict(extra="forbid")

    id: NonBlank
    suite: BlindSuite
    family: NonBlank
    scenario: NonBlank | None = None
    target: NonBlank
    messages: History
    context: FrozenContext = Field(default_factory=FrozenContext)

    @model_validator(mode="before")
    @classmethod
    def read_inline_context(cls, data):
        # Also accept the leading retrieved-context message from the written plan.
        if not isinstance(data, dict) or not isinstance(data.get("messages"), list):
            return data
        messages = data["messages"]
        first = messages[0] if messages else None
        if not isinstance(first, dict) or first.get("role") != "system":
            return data
        content = first.get("content")
        if not isinstance(content, str) or not content.startswith(CONTEXT_PREFIX):
            raise ValueError(
                "a leading system message must contain retrieved contextual data"
            )
        if "context" in data:
            raise ValueError("provide context either in its own field or in messages")
        return {
            **data,
            "context": json.loads(content.removeprefix(CONTEXT_PREFIX)),
            "messages": messages[1:],
        }


class RubricInputs(FrozenContext):
    history: History


class RubricCase(BaseModel):
    model_config = ConfigDict(extra="forbid")

    id: NonBlank
    category: NonBlank
    subtype: NonBlank
    difficulty: NonBlank
    expected_behavior: NonBlank | None = None
    notes: NonBlank | None = None
    scenario: NonBlank | None = None
    suite: BlindSuite | None = None
    inputs: RubricInputs
    must: list[NonBlank]
    must_not: list[NonBlank]

    @model_validator(mode="after")
    def check_rubric(self):
        if self.suite is None and self.category not in SUITE_BY_CATEGORY:
            raise ValueError(f"Specify suite for category {self.category!r}")
        if not (self.must or self.must_not):
            raise ValueError("Provide at least one criterion in must or must_not")
        return self


BLIND_CASE_ADAPTER = TypeAdapter(BlindCase | RubricCase)

# Rubric cases that say whether to ask first are also scored as clarify or answer.
# answer_and_ask is left out, since a good reply to one could go either way.
GOLD_KIND_BY_BEHAVIOR: dict[str, Kind] = {
    "ask_first": "clarify",
    "proceed_no_question": "answer",
}
SKIPPED_BEHAVIORS = {"answer_and_ask"}


@dataclass(frozen=True)
class PreparedCase:
    id: str
    suite: str
    family: str
    messages: Messages
    scenario: str | None = None
    target: str | None = None
    gold_kind: Kind | None = None
    rubric: dict[str, list[str]] | None = None
    metadata: dict[str, str] | None = None

    def reviewer_input(self) -> dict:
        data = {
            "id": self.id,
            "suite": self.suite,
            "family": self.family,
            "messages": self.messages,
        }
        if self.target is not None:
            data["target"] = self.target
        if self.rubric is not None:
            data.update(self.rubric)
            data.update(self.metadata or {})
        return data


def parse_blind_cases(
    contents: str, path: Path, seen: dict[str, str]
) -> list[BlindCase | RubricCase]:
    if path.suffix.lower() == ".json":
        try:
            entries = json.loads(contents)
        except json.JSONDecodeError as error:
            raise ValueError(f"{path}: {error}") from None
        if not isinstance(entries, list):
            raise ValueError(f"{path}: expected a JSON array of cases")
        rows = [
            (f"{path} item {number}", entry) for number, entry in enumerate(entries, 1)
        ]
        validate = BLIND_CASE_ADAPTER.validate_python
    else:
        rows = [
            (f"{path}:{number}", line)
            for number, line in enumerate(contents.split("\n"), 1)
            if line.strip()
        ]
        validate = BLIND_CASE_ADAPTER.validate_json

    cases = []
    problems = []
    for location, entry in rows:
        try:
            case = validate(entry)
        except ValidationError as error:
            problems.append(f"{location}: {error}")
            continue
        if case.id in seen:
            problems.append(
                f"{location}: duplicate case ID {case.id!r}, first used in {seen[case.id]}"
            )
        seen.setdefault(case.id, location)
        cases.append(case)
    if problems:
        raise ValueError("\n".join(problems))
    return cases


def prepare_messages(
    turns: list[Turn], context: FrozenContext, mode: str, prompt: str
) -> Messages:
    history = [turn.model_dump() for turn in turns]
    if mode == "prompt-only":
        return [{"role": "system", "content": prompt}, *history]
    messages = build_turn_messages(
        **context.model_dump(exclude={"history"}), history=history
    )
    messages[0]["content"] = prompt
    return messages


def read_prompt(path: Path | None) -> str:
    if path is None:
        return " ".join(SYSTEM_PROMPT.splitlines())
    prompt = path.read_text(encoding="utf-8-sig").strip()
    if not prompt:
        raise ValueError(f"{path}: system prompt is empty")
    return prompt


def prepare_blind_case(
    case: BlindCase | RubricCase, mode: str, prompt: str
) -> PreparedCase:
    if isinstance(case, RubricCase):
        return PreparedCase(
            id=case.id,
            suite=case.suite or SUITE_BY_CATEGORY[case.category],
            family=case.category,
            scenario=case.scenario,
            messages=prepare_messages(case.inputs.history, case.inputs, mode, prompt),
            rubric={"must": case.must, "must_not": case.must_not},
            metadata=case.model_dump(
                include={"subtype", "difficulty", "expected_behavior", "notes"},
                exclude_none=True,
            ),
        )
    return PreparedCase(
        id=case.id,
        suite=case.suite,
        family=case.family,
        scenario=case.scenario,
        target=case.target,
        messages=prepare_messages(case.messages, case.context, mode, prompt),
    )


def rubric_clarification_cases(
    mode: str, prompt: str
) -> tuple[dict[Path, bytes], list[PreparedCase]]:
    """Rubric cases with an expected_behavior, as clarification cases"""
    sources: dict[Path, bytes] = {}
    prepared: list[PreparedCase] = []
    seen: dict[str, str] = {}
    for source in sorted(BLIND_CASE_DIR.glob("*.json")):
        raw = source.read_bytes()
        cases = [
            case
            for case in parse_blind_cases(raw.decode("utf-8-sig"), source, seen)
            if isinstance(case, RubricCase) and case.expected_behavior is not None
        ]
        for case in cases:
            behavior = case.expected_behavior
            if behavior in SKIPPED_BEHAVIORS:
                continue
            if behavior not in GOLD_KIND_BY_BEHAVIOR:
                raise ValueError(f"{case.id}: unknown expected_behavior {behavior!r}")
            prepared.append(
                PreparedCase(
                    id=case.id,
                    suite="clarification",
                    family=behavior,
                    scenario=case.scenario,
                    messages=prepare_messages(
                        case.inputs.history, case.inputs, mode, prompt
                    ),
                    gold_kind=GOLD_KIND_BY_BEHAVIOR[behavior],
                )
            )
        if cases:
            sources[source] = raw
    return sources, prepared


def prepare_cases(
    suite: str, path: Path | None, mode: str, prompt: str
) -> tuple[dict[Path, bytes], list[PreparedCase]]:
    if suite == "clarification":
        extra_sources: dict[Path, bytes] = {}
        extra_cases: list[PreparedCase] = []
        if path is None:
            path = DATASET_DIR / "cases.jsonl"
            extra_sources, extra_cases = rubric_clarification_cases(mode, prompt)
        raw = path.read_bytes()
        cases = [
            PreparedCase(
                id=case.id,
                suite=suite,
                family=case.category,
                messages=prepare_messages(case.history, FrozenContext(), mode, prompt),
                gold_kind=case.gold_kind,
            )
            for case in load_cases(path)
        ]
        if raw != path.read_bytes():
            raise ValueError(f"{path}: file changed while it was being read")
        repeated = {case.id for case in cases} & {case.id for case in extra_cases}
        if repeated:
            raise ValueError(f"Case IDs used twice: {', '.join(sorted(repeated))}")
        return {path: raw, **extra_sources}, cases + extra_cases

    if path is None:
        paths = sorted(
            source
            for source in BLIND_CASE_DIR.iterdir()
            if source.suffix.lower() == ".json" and source.is_file()
        )
        if not paths:
            raise ValueError(f"No JSON case files in {BLIND_CASE_DIR}")
    else:
        paths = [path]
    sources = {source: source.read_bytes() for source in paths}
    seen: dict[str, str] = {}
    parsed = [
        case
        for source, raw in sources.items()
        for case in parse_blind_cases(raw.decode("utf-8-sig"), source, seen)
    ]
    if not parsed:
        raise ValueError(f"No cases in {', '.join(source.name for source in sources)}")
    return sources, [prepare_blind_case(case, mode, prompt) for case in parsed]
