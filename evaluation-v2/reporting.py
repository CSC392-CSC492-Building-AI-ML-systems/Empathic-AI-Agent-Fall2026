"""Display the baseline and fine-tuned model scores from a saved run."""

from bisect import bisect_left
from collections import Counter
from itertools import accumulate
from pathlib import Path

from benchmarks.run_mentalhealthbench import load

from .runner import ARMS
from .scoring import DIMENSIONS


def _count_row(
    label: str, counts: dict[str, int], total: int
) -> tuple[str, str, str, str]:
    baseline, tuned = (counts[arm] for arm in ARMS)
    if total == 0:
        return label, "n/a", "n/a", "n/a"
    return label, f"{baseline}/{total}", f"{tuned}/{total}", f"{tuned - baseline:+d}"


def _blind_metrics(empathy: dict | None) -> list[tuple[str, str, str, str]]:
    if not empathy:
        return []

    means = empathy["mean_out_of_6"]
    delta = empathy["paired_delta_out_of_6"]
    rows = [
        (
            "Mean empathy (/6)",
            f"{means['baseline']:.2f}",
            f"{means['tuned']:.2f}",
            f"{delta:+.2f}",
        )
    ]
    axes = empathy["dimension_means_out_of_2"]
    for dimension in DIMENSIONS:
        baseline, tuned = (axes[arm][dimension] for arm in ARMS)
        delta = empathy["dimension_deltas_out_of_2"][dimension]
        rows.append(
            (
                f"{dimension.capitalize()} (/2)",
                f"{baseline:.2f}",
                f"{tuned:.2f}",
                f"{delta:+.2f}",
            )
        )
    return rows


def _paired_bootstrap_interval(deltas: tuple[int, ...]) -> str:
    """Format the 95% percentile interval for resampled paired mean changes."""
    pairs = len(deltas)
    if pairs < 2:
        return "n/a"

    frequencies = Counter(deltas)
    # Track the number of resamples for each possible sum of paired changes.
    distribution = Counter({0: 1})
    for _ in range(pairs):
        next_distribution: Counter[int] = Counter()
        for subtotal, count in distribution.items():
            for delta, frequency in frequencies.items():
                next_distribution[subtotal + delta] += count * frequency
        distribution = next_distribution

    sums, counts = zip(*sorted(distribution.items()), strict=True)
    cumulative = list(accumulate(counts))
    total = cumulative[-1]
    # Round up the ranks for the 2.5th and 97.5th percentiles.
    lower, upper = (
        sums[bisect_left(cumulative, (total * cutoff + 39) // 40)] / pairs
        for cutoff in (1, 39)
    )
    return f"[{lower:+.2f}, {upper:+.2f}]"


def _empathy_intervals(cases: list[dict]) -> list[str]:
    deltas = [
        tuple(
            tuned - baseline
            for baseline, tuned in zip(
                row["baseline"]["scores"], row["tuned"]["scores"], strict=True
            )
        )
        for row in cases
        if row["suite"] == "empathy"
    ]
    if not deltas:
        return []
    return [
        _paired_bootstrap_interval(tuple(map(sum, deltas))),
        *(_paired_bootstrap_interval(axis) for axis in zip(*deltas, strict=True)),
    ]


def _clarification_metrics(scores: dict) -> list[tuple[str, str, str, str]]:
    metrics = (
        ("Correct ask/answer decisions", "correct", "pairs"),
        (
            "Unnecessary clarifications (lower is better)",
            "unnecessary_clarifications",
            "answer_cases",
        ),
        (
            "Missed clarifications (lower is better)",
            "missed_clarifications",
            "clarify_cases",
        ),
    )
    rows = [
        _count_row(label, {arm: scores[arm][metric] for arm in ARMS}, scores[total])
        for label, metric, total in metrics
    ]
    for category, group in scores["by_category"].items():
        correct = {arm: group[arm]["correct"] for arm in ARMS}
        label = category.replace("_", " ").capitalize()
        rows.append(_count_row(f"{label} correct", correct, group["pairs"]))
    return rows


def print_summary(path: Path) -> int:
    report = load(path)
    if (
        not isinstance(report, dict)
        or not {"models", "coverage"} <= report.keys()
        or not {"empathy", "clarification"} & report.keys()
    ):
        raise ValueError(f"{path} is not a scored evaluation-v2 results file")

    is_clarification = "clarification" in report
    if is_clarification:
        rows = _clarification_metrics(report["clarification"])
        intervals = []
    else:
        rows = _blind_metrics(report["empathy"])
        intervals = _empathy_intervals(report.get("cases", []))

    for arm in ARMS:
        print(f"{arm.capitalize()}: {report['models'][arm]}")
    for suite, counts in report["coverage"].items():
        print(
            f"{suite.capitalize()} coverage: {counts['completed']}/{counts['expected']} paired cases"
        )
    print()

    if not rows:
        print("No paired empathy scores available.")
        return 0

    width = max(map(len, (row[0] for row in rows)))
    header = f"{'Metric':<{width}}  {'Baseline':>8}  {'Tuned':>8}  {'Change':>8}"
    divider = f"{'-' * width}  {'-' * 8}  {'-' * 8}  {'-' * 8}"
    if intervals:
        interval_width = max(len("95% CI"), max(map(len, intervals)))
        header += f"  {'95% CI':>{interval_width}}"
        divider += f"  {'-' * interval_width}"
    print(header)
    print(divider)
    for index, (label, baseline, tuned, delta) in enumerate(rows):
        line = f"{label:<{width}}  {baseline:>8}  {tuned:>8}  {delta:>8}"
        if intervals:
            line += f"  {intervals[index]:>{interval_width}}"
        print(line)

    if is_clarification:
        print("\nChange = tuned minus baseline, in score points or case counts.")
        if review := report.get("grading_metadata", {}).get("review"):
            print(f"Grading review: {review}")
    return 0
