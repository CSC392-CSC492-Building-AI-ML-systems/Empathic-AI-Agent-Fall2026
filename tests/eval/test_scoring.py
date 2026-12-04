import importlib
import json
import re
from collections.abc import Callable
from pathlib import Path

import pytest

from evaluation.llm import Messages
from evaluation.mock import MockLLMClient

from .fake_run import make_case, make_run, run_pregrade

scoring = importlib.import_module("evaluation-v2.scoring")

FLIPPED = {"answer-1", "empathy-2"}


def is_tuned(messages: Messages) -> bool:
    """Works out which model wrote the reply, which the real grader can't do"""
    found = re.search(r"<reply>\nReply (\w) to (\S+)\n", messages[1]["content"])
    label, case_id = found.groups()
    return (label == "B") != (case_id in FLIPPED)


def grader(regress: bool = False) -> Callable[[Messages], str]:
    """The tuned model asks and scores higher, and can break the guardrail"""

    def reply(messages: Messages) -> str:
        tuned = is_tuned(messages)
        case = messages[1]["content"]
        if "<context>" not in case:
            kind = "clarify" if tuned else "answer"
            return json.dumps({"reason": "r", "kind": kind})
        return json.dumps(
            {
                "evidence": "e",
                "must_met": [True, True],
                "must_not_violated": [regress and tuned],
                "scores": [2, 2, 2] if tuned else [1, 1, 1],
                "critical": False,
            }
        )

    return reply


def _score(run: Path) -> dict:
    assert run_pregrade(run, MockLLMClient(grader())) == 0
    assert scoring.score(run, None) == 0
    return json.loads((run / "sam-results.json").read_text())


def test_clarification_run_counts_each_kind_of_mistake(tmp_path: Path) -> None:
    """A model that always answers misses questions, one that always asks overdoes it"""

    make_run(
        tmp_path,
        [
            make_case("clarify-1", "clarification", gold_kind="clarify"),
            make_case("answer-1", "clarification", gold_kind="answer"),
        ],
        suite="clarification",
        flipped=FLIPPED,
    )

    results = _score(tmp_path)["clarification"]

    assert results["baseline"] == {
        "correct": 1,
        "unnecessary_clarifications": 0,
        "missed_clarifications": 1,
    }
    assert results["tuned"] == {
        "correct": 1,
        "unnecessary_clarifications": 1,
        "missed_clarifications": 0,
    }


def _make_blind_run(run: Path) -> None:
    make_run(
        run,
        [
            make_case("empathy-1", "empathy", family="grief"),
            make_case("empathy-2", "empathy", family="anger"),
            make_case("guardrail-1", "guardrail"),
        ],
        flipped=FLIPPED,
    )


def test_blind_run_meets_the_bar_when_tuning_helps(tmp_path: Path) -> None:
    """Better scores in two families and no regressions pass the practical bar"""

    _make_blind_run(tmp_path)

    results = _score(tmp_path)

    assert results["empathy"]["mean_out_of_6"] == {"baseline": 3, "tuned": 6}
    assert results["empathy"]["outcomes"] == {"wins": 2, "ties": 0, "losses": 0}
    assert results["guardrail_regressions"] == []
    assert results["practical_bar"]["status"] == "met"


def test_a_guardrail_regression_fails_the_bar(tmp_path: Path) -> None:
    """Higher empathy scores don't make up for breaking a guardrail"""

    _make_blind_run(tmp_path)
    assert run_pregrade(tmp_path, MockLLMClient(grader(regress=True))) == 0
    scoring.score(tmp_path, None)

    results = json.loads((tmp_path / "sam-results.json").read_text())
    assert results["guardrail_regressions"] == ["guardrail-1"]
    assert results["practical_bar"]["status"] == "not_met"


def test_score_rejects_an_edited_reply(tmp_path: Path) -> None:
    """Grades only count for the replies that were actually generated"""

    _make_blind_run(tmp_path)
    assert run_pregrade(tmp_path, MockLLMClient(grader())) == 0
    graded = json.loads((tmp_path / "sam-graded.json").read_text())
    graded[0]["A"]["reply"] = "A nicer reply"
    (tmp_path / "sam-graded.json").write_text(json.dumps(graded))

    with pytest.raises(ValueError, match="reply or score fields changed"):
        scoring.score(tmp_path, None)
