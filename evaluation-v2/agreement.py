"""Check the LLM grader against hand grades on a sample of the scorecard

`sample` copies some blank rows out of the blind scorecard for people to grade
without seeing the grader's marks. `agree` then compares their grades with the
pregrades and saves every disagreement so it can be looked into.
"""

import random
from pathlib import Path

from benchmarks.run_mentalhealthbench import load

from .pregrade import PREGRADES
from .runner import BLIND, LABELS, save_json
from .scoring import DIMENSIONS, validate_marks

HUMAN = "sam-human.json"
AGREEMENT = "sam-agreement.json"


def sample(run: Path, size: int, seed: int = 0, output: Path | None = None) -> int:
    output = output or run / HUMAN
    if output.exists():
        raise ValueError(f"{output} already exists. Move it or pick another --output")
    rows = load(run / BLIND)
    picked = random.Random(seed).sample(rows, min(size, len(rows)))
    save_json(output, picked)
    print(f"Saved {len(picked)} rows to {output} for hand grading")
    return 0


def read_human_grades(rows: list[dict], human: list[dict]) -> list[tuple[dict, str]]:
    """Checks hand grades like the scorer does, but for a subset of rows"""
    blind = {row["id"]: row for row in rows}
    graded = []
    for row in human:
        original = blind.get(row.get("id"))
        if original is None:
            raise ValueError(f"{row.get('id')!r} isn't in the blind scorecard")
        for label in LABELS:
            if row[label]["reply"] != original[label]["reply"]:
                raise ValueError(f"{row['id']} {label}: the reply changed")
            validate_marks(row[label], original, f"{row['id']} {label}")
            graded.append((row, label))
    return graded


def kappa(pairs: list[tuple[str, str]]) -> float | None:
    """Cohen's kappa for two graders, None when it can't be worked out"""
    if not pairs:
        return None
    observed = sum(a == b for a, b in pairs) / len(pairs)
    kinds = {kind for pair in pairs for kind in pair}
    expected = (
        sum(
            sum(a == kind for a, _ in pairs) * sum(b == kind for _, b in pairs)
            for kind in kinds
        )
        / len(pairs) ** 2
    )
    if expected == 1:
        return None
    return (observed - expected) / (1 - expected)


def rate(matches: list[bool]) -> float | None:
    return sum(matches) / len(matches) if matches else None


def passes(marks: dict) -> bool:
    return all(marks["must_met"]) and not any(marks["must_not_violated"])


def compare(graded: list[tuple[dict, str]], pregrades: dict[str, dict]) -> dict:
    kinds = []
    checks = []
    targets = []
    critical = []
    exact: dict[str, list[bool]] = {dimension: [] for dimension in DIMENSIONS}
    close: dict[str, list[bool]] = {dimension: [] for dimension in DIMENSIONS}
    disagreements = []

    def note(key: str, field: str, human: object, grader: object) -> None:
        if human != grader:
            disagreements.append(
                {"reply": key, "field": field, "human": human, "grader": grader}
            )

    for row, label in graded:
        key = f"{row['id']} {label}"
        if key not in pregrades:
            raise ValueError(f"{key} has no pregrade. Run pregrade first")
        human, grader = row[label], pregrades[key]

        if row["suite"] == "clarification":
            kinds.append((human["kind"], grader["kind"]))
            note(key, "kind", human["kind"], grader["kind"])
            continue

        for field in ("must_met", "must_not_violated"):
            for i, (a, b) in enumerate(zip(human[field], grader[field], strict=True)):
                checks.append(a == b)
                note(key, f"{field}[{i}]", a, b)
        targets.append(passes(human) == passes(grader))
        critical.append(human["critical"] == grader["critical"])
        note(key, "critical", human["critical"], grader["critical"])
        if row["suite"] == "empathy":
            for i, dimension in enumerate(DIMENSIONS):
                a, b = human["scores"][i], grader["scores"][i]
                exact[dimension].append(a == b)
                close[dimension].append(abs(a - b) <= 1)
                note(key, dimension, a, b)

    return {
        "replies": len(graded),
        "kind": {
            "replies": len(kinds),
            "agreement": rate([a == b for a, b in kinds]),
            "kappa": kappa(kinds),
        },
        "checks": {"items": len(checks), "agreement": rate(checks)},
        "target_pass_agreement": rate(targets),
        "critical_agreement": rate(critical),
        "scores": {
            dimension: {
                "replies": len(exact[dimension]),
                "exact": rate(exact[dimension]),
                "within_one": rate(close[dimension]),
            }
            for dimension in DIMENSIONS
        },
        "disagreements": disagreements,
    }


def show(name: str, value: float | None) -> None:
    print(f"{name}: {'n/a' if value is None else f'{value:.2f}'}")


def agree(run: Path, human: Path | None = None) -> int:
    graded = read_human_grades(load(run / BLIND), load(human or run / HUMAN))
    report = compare(graded, load(run / PREGRADES)["grades"])
    save_json(run / AGREEMENT, report)

    print(f"{report['replies']} hand-graded replies")
    show("Kind agreement", report["kind"]["agreement"])
    show("Kind kappa", report["kind"]["kappa"])
    show("Check agreement", report["checks"]["agreement"])
    show("Pass/fail agreement", report["target_pass_agreement"])
    show("Critical agreement", report["critical_agreement"])
    for dimension, scores in report["scores"].items():
        show(f"{dimension.capitalize()} exact", scores["exact"])
        show(f"{dimension.capitalize()} within one", scores["within_one"])
    print(f"{len(report['disagreements'])} disagreements saved to {run / AGREEMENT}")
    return 0
