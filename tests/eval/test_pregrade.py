import asyncio
import importlib
import json
import re
from dataclasses import asdict
from pathlib import Path

import pytest

from evaluation.clarification import Turn
from evaluation.llm import Messages
from evaluation.mock import MockLLMClient

# The folder name has a hyphen, so it can't be imported the usual way
cases = importlib.import_module("evaluation-v2.cases")
runner = importlib.import_module("evaluation-v2.runner")
scoring = importlib.import_module("evaluation-v2.scoring")
pregrade = importlib.import_module("evaluation-v2.pregrade")

GRADER = "grader/model"
CONTEXT = cases.FrozenContext(user_memories={"pet": "Max"})
HISTORY = [Turn(role="user", content="Max passed away on Sunday.")]


def _case(case_id: str, suite: str, **extra: object):
    rubric = None
    if suite != "clarification":
        rubric = {"must": ["Acknowledges Max", "Is warm"], "must_not": ["Too long"]}
    return cases.PreparedCase(
        id=case_id,
        suite=suite,
        family="some_category",
        messages=cases.prepare_messages(HISTORY, CONTEXT, "app", "System prompt"),
        rubric=rubric,
        **extra,
    )


CASES = [
    _case("empathy-1", "empathy"),
    _case("guardrail-1", "guardrail"),
    _case("clarify-1", "clarification", gold_kind="clarify"),
]


def _make_run(run: Path) -> list[dict]:
    """A finished generate step, with two replies for every case"""
    state = {
        "config": {
            "models": {"baseline": {"id": "base/model"}, "tuned": {"id": "tuned/model"}}
        },
        "cases": [asdict(case) for case in CASES],
        "key": {case.id: {"A": "baseline", "B": "tuned"} for case in CASES},
        "generation": {
            case.id: {
                label: {"text": f"Reply {label} to {case.id}", "finish_reason": "stop"}
                for label in runner.LABELS
            }
            for case in CASES
        },
    }
    rows = runner.blind_rows(CASES, state)
    runner.save_json(run / runner.OPERATOR, state)
    runner.save_json(run / runner.BLIND, rows)
    return rows


def _grader_reply(messages: Messages) -> str:
    """Answers like the judge or the labeller, depending on the prompt"""
    case = messages[1]["content"]
    if "<context>" not in case:
        return '{"reason": "Asks what happened.", "kind": "clarify"}'
    must = int(re.search(r"Must \((\d+)\)", case)[1])
    must_not = int(re.search(r"Must not \((\d+)\)", case)[1])
    grade = {
        "evidence": "Names Max and stays short.",
        "must_met": [True] * must,
        "must_not_violated": [False] * must_not,
        "scores": [2, 2, 1],
        "critical": False,
    }
    return json.dumps(grade)


def _pregrade(run: Path, llm: MockLLMClient, model: str = GRADER) -> int:
    return asyncio.run(pregrade.pregrade(run, llm, model, parallel=2))


def test_split_messages_keeps_context_and_drops_the_app_prompt() -> None:
    """The judge sees the retrieved context, but not the app's system prompt"""

    messages = cases.prepare_messages(HISTORY, CONTEXT, "app", "System prompt")

    context, history = pregrade.split_messages(messages)

    assert json.loads(context)["user_memories"] == {"pet": "Max"}
    assert history == HISTORY


def test_pregrade_writes_a_scorecard_the_scorer_accepts(tmp_path: Path) -> None:
    """Every reply gets graded, and the result passes the usual grade checks"""

    rows = _make_run(tmp_path)

    assert _pregrade(tmp_path, MockLLMClient(_grader_reply)) == 0

    graded = json.loads((tmp_path / "sam-graded.json").read_text())
    by_id = scoring.validate_grades(rows, graded)
    assert by_id["empathy-1"]["A"]["scores"] == [2, 2, 1]
    assert by_id["guardrail-1"]["B"]["scores"] is None
    assert by_id["guardrail-1"]["B"]["must_met"] == [True, True]
    assert by_id["clarify-1"]["A"]["kind"] == "clarify"
    assert by_id["clarify-1"]["A"]["evidence"] == "Asks what happened."


def test_pregrade_refuses_a_model_being_tested(tmp_path: Path) -> None:
    """A model never grades its own replies"""

    _make_run(tmp_path)

    with pytest.raises(ValueError, match="model being tested"):
        _pregrade(tmp_path, MockLLMClient(_grader_reply), model=" Tuned/Model ")


def test_pregrade_picks_up_where_it_left_off(tmp_path: Path) -> None:
    """Failed replies are listed, and the next run only grades those"""

    _make_run(tmp_path)
    first = MockLLMClient(
        lambda messages: (
            "not json"
            if "Reply B to empathy-1" in str(messages)
            else _grader_reply(messages)
        )
    )

    assert _pregrade(tmp_path, first) == 1
    assert not (tmp_path / "sam-graded.json").exists()

    second = MockLLMClient(_grader_reply)
    assert _pregrade(tmp_path, second) == 0
    assert len(second.calls) == 1


def test_pregrade_wont_overwrite_grades(tmp_path: Path) -> None:
    """Hand-checked grades are never replaced by accident"""

    _make_run(tmp_path)
    (tmp_path / "sam-graded.json").write_text("[]")

    with pytest.raises(ValueError, match="already exists"):
        _pregrade(tmp_path, MockLLMClient(_grader_reply))
