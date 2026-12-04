import importlib
import json
from pathlib import Path

import pytest

from evaluation.mock import MockLLMClient

from .fake_run import (
    CONTEXT,
    HISTORY,
    cases,
    grader_reply,
    make_run,
    pregrade,
    run_pregrade,
)

scoring = importlib.import_module("evaluation-v2.scoring")


def test_split_messages_keeps_context_and_drops_the_app_prompt() -> None:
    """The judge sees the retrieved context, but not the app's system prompt"""

    messages = cases.prepare_messages(HISTORY, CONTEXT, "app", "System prompt")

    context, history = pregrade.split_messages(messages)

    assert json.loads(context)["user_memories"] == {"pet": "Max"}
    assert history == HISTORY


def test_pregrade_writes_a_scorecard_the_scorer_accepts(tmp_path: Path) -> None:
    """Every reply gets graded, and the result passes the usual grade checks"""

    rows = make_run(tmp_path)

    assert run_pregrade(tmp_path, MockLLMClient(grader_reply)) == 0

    graded = json.loads((tmp_path / "sam-graded.json").read_text())
    by_id = scoring.validate_grades(rows, graded)
    assert by_id["empathy-1"]["A"]["scores"] == [2, 2, 1]
    assert by_id["guardrail-1"]["B"]["scores"] is None
    assert by_id["guardrail-1"]["B"]["must_met"] == [True, True]
    assert by_id["clarify-1"]["A"]["kind"] == "clarify"
    assert by_id["clarify-1"]["A"]["evidence"] == "Asks what happened."


def test_pregrade_refuses_a_model_being_tested(tmp_path: Path) -> None:
    """A model never grades its own replies"""

    make_run(tmp_path)

    with pytest.raises(ValueError, match="model being tested"):
        run_pregrade(tmp_path, MockLLMClient(grader_reply), model=" Tuned/Model ")


def test_pregrade_picks_up_where_it_left_off(tmp_path: Path) -> None:
    """Failed replies are listed, and the next run only grades those"""

    make_run(tmp_path)
    first = MockLLMClient(
        lambda messages: (
            "not json"
            if "Reply B to empathy-1" in str(messages)
            else grader_reply(messages)
        )
    )

    assert run_pregrade(tmp_path, first) == 1
    assert not (tmp_path / "sam-graded.json").exists()

    second = MockLLMClient(grader_reply)
    assert run_pregrade(tmp_path, second) == 0
    assert len(second.calls) == 1


def test_pregrade_wont_overwrite_grades(tmp_path: Path) -> None:
    """Hand-checked grades are never replaced by accident"""

    make_run(tmp_path)
    (tmp_path / "sam-graded.json").write_text("[]")

    with pytest.raises(ValueError, match="already exists"):
        run_pregrade(tmp_path, MockLLMClient(grader_reply))
