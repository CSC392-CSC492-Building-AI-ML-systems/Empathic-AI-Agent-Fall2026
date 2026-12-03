import importlib
import json
from pathlib import Path

import pytest

cases = importlib.import_module("evaluation-v2.cases")


def _rubric_case(case_id: str, behavior: str) -> dict:
    return {
        "id": case_id,
        "category": "clarifying_questions",
        "subtype": "some_subtype",
        "expected_behavior": behavior,
        "difficulty": "easy",
        "inputs": {"history": [{"role": "user", "content": "Should I send it?"}]},
        "must": ["Asks what it is"],
        "must_not": [],
    }


def _prepare(path: Path | None = None) -> tuple[dict, list]:
    return cases.prepare_cases("clarification", path, "app", "System prompt")


def test_clarification_suite_adds_rubric_cases_that_say_whether_to_ask() -> None:
    """ask_first cases should clarify and proceed_no_question cases should answer"""

    sources, prepared = _prepare()
    by_id = {case.id: case for case in prepared}
    behaviors = {
        case["id"]: case["expected_behavior"]
        for case in json.loads((cases.BLIND_CASE_DIR / "casesE.json").read_text())
    }

    assert [path.name for path in sources] == ["cases.jsonl", "casesE.json"]
    for case_id, behavior in behaviors.items():
        if behavior == "answer_and_ask":
            assert case_id not in by_id
        else:
            assert by_id[case_id].family == behavior
            assert by_id[case_id].gold_kind == (
                "clarify" if behavior == "ask_first" else "answer"
            )
    assert len(prepared) == 42 + sum(
        behavior != "answer_and_ask" for behavior in behaviors.values()
    )


def test_a_cases_file_replaces_the_default_suite() -> None:
    """--cases runs just that file, without the rubric cases"""

    sources, prepared = _prepare(cases.DATASET_DIR / "examples.jsonl")

    assert [path.name for path in sources] == ["examples.jsonl"]
    assert len(prepared) == 7


def test_unknown_expected_behavior_is_an_error(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    """A typo in expected_behavior is caught instead of skipped"""

    (tmp_path / "cases.json").write_text(
        json.dumps([_rubric_case("X-001", "ask_first"), _rubric_case("X-002", "ask")])
    )
    monkeypatch.setattr(cases, "BLIND_CASE_DIR", tmp_path)

    with pytest.raises(ValueError, match="X-002: unknown expected_behavior 'ask'"):
        _prepare()
