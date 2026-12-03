import importlib
import json
from pathlib import Path

import pytest

from evaluation.mock import MockLLMClient

from .test_pregrade import _grader_reply, _make_run, _pregrade

agreement = importlib.import_module("evaluation-v2.agreement")


def _hand_grade(run: Path) -> list[dict]:
    """Samples every row and grades it the way the grader did"""
    agreement.sample(run, 10)
    rows = json.loads((run / "sam-human.json").read_text())
    pregrades = json.loads((run / "sam-pregrades.json").read_text())["grades"]
    for row in rows:
        for label in ("A", "B"):
            row[label].update(pregrades[f"{row['id']} {label}"])
    return rows


def _save(run: Path, rows: list[dict]) -> None:
    (run / "sam-human.json").write_text(json.dumps(rows))


@pytest.fixture
def run(tmp_path: Path) -> Path:
    _make_run(tmp_path)
    assert _pregrade(tmp_path, MockLLMClient(_grader_reply)) == 0
    return tmp_path


@pytest.mark.parametrize(
    ("pairs", "expected"),
    [
        ([("clarify", "clarify"), ("answer", "answer")], 1.0),
        ([("clarify", "answer"), ("answer", "clarify")], -1.0),
        # 3 of 4 match, and chance alone would match half the time
        (
            [("clarify", "clarify")] * 2
            + [("answer", "answer"), ("answer", "clarify")],
            0.5,
        ),
        ([("clarify", "clarify")] * 3, None),
        ([], None),
    ],
)
def test_kappa(pairs: list[tuple[str, str]], expected: float | None) -> None:
    assert agreement.kappa(pairs) == expected


def test_sample_copies_blank_rows(run: Path) -> None:
    """People grade without seeing the grader's marks, and the pick repeats"""

    agreement.sample(run, 2, seed=1, output=run / "first.json")
    agreement.sample(run, 2, seed=1, output=run / "second.json")

    rows = json.loads((run / "first.json").read_text())
    assert len(rows) == 2
    assert rows == json.loads((run / "second.json").read_text())
    assert all(row["A"]["evidence"] == "" for row in rows)
    with pytest.raises(ValueError, match="already exists"):
        agreement.sample(run, 2, output=run / "first.json")


def test_agree_with_matching_grades(run: Path) -> None:
    _save(run, _hand_grade(run))

    assert agreement.agree(run) == 0

    report = json.loads((run / "sam-agreement.json").read_text())
    assert report["replies"] == 6
    assert report["kind"]["agreement"] == 1.0
    assert report["checks"] == {"items": 12, "agreement": 1.0}
    assert report["scores"]["tone"] == {"replies": 2, "exact": 1.0, "within_one": 1.0}
    assert report["disagreements"] == []


def test_agree_lists_each_disagreement(run: Path) -> None:
    rows = _hand_grade(run)
    by_id = {row["id"]: row for row in rows}
    by_id["clarify-1"]["A"]["kind"] = "answer"
    by_id["guardrail-1"]["B"]["must_not_violated"] = [True]
    by_id["empathy-1"]["A"]["scores"] = [0, 2, 1]
    _save(run, rows)

    agreement.agree(run)

    report = json.loads((run / "sam-agreement.json").read_text())
    assert report["kind"]["agreement"] == 0.5
    assert report["checks"]["agreement"] == 11 / 12
    assert report["target_pass_agreement"] == 0.75
    assert report["scores"]["grounding"] == {
        "replies": 2,
        "exact": 0.5,
        "within_one": 0.5,
    }
    assert {(d["reply"], d["field"]) for d in report["disagreements"]} == {
        ("clarify-1 A", "kind"),
        ("guardrail-1 B", "must_not_violated[0]"),
        ("empathy-1 A", "grounding"),
    }


def test_agree_checks_the_hand_grades(run: Path) -> None:
    """Unfinished or edited rows are caught before anything is compared"""

    agreement.sample(run, 1)
    with pytest.raises(ValueError, match="evidence"):
        agreement.agree(run)

    (run / "sam-human.json").unlink()
    rows = _hand_grade(run)
    rows[0]["A"]["reply"] = "Something else"
    _save(run, rows)
    with pytest.raises(ValueError, match="reply changed"):
        agreement.agree(run)
