"""Generate, compare and score model versions on the shared EQ-Bench 4 cases."""

import argparse
import json
import os
import sys
from collections import Counter
from hashlib import sha256
from math import comb
from pathlib import Path
from random import Random
from statistics import quantiles
from unittest.mock import patch

CASES = Path(__file__).resolve().parent / "cases"
PRESETS = {"pilot10": "eqbench_pilot10.json", "heldout30": "eqbench_heldout30.json"}
ROUTER_URL = "https://openrouter.ai/api/v1/chat/completions"
APP_HEADING = "## APP SYSTEM PROMPT\n\n"


def load(path):
    return json.loads(path.read_bytes())


def save(path, data):
    path.parent.mkdir(parents=True, exist_ok=True)
    temp = path.with_suffix(path.suffix + ".tmp")
    temp.write_text(
        json.dumps(data, ensure_ascii=False, indent=2) + "\n", encoding="utf-8"
    )
    temp.replace(path)


def key(name):
    value = os.environ.get(name, "").strip()
    if not value:
        raise ValueError(f"Set {name} in the environment for the live run.")
    return value


def case_set(name):
    path = CASES / PRESETS[name]
    data = load(path)
    docs = {doc["id"]: doc for doc in data["docs"]}
    protocol = data["protocol"]
    if len(docs) != len(data["docs"]) or set(protocol["judge_by_case"]) != set(docs):
        raise ValueError(f"Invalid case IDs or judge assignments in {path}.")
    return path, docs, protocol


def bind_output(path, settings):
    metadata = path.with_suffix(".settings.json")
    if metadata.is_file():
        if load(metadata) != settings:
            raise ValueError(
                f"Output settings changed. Use a new output path for {path.name}."
            )
    elif path.exists():
        raise ValueError(
            f"Use a new output path or restore the settings file for {path.name}."
        )
    else:
        save(metadata, settings)


def load_run(path, docs, protocol):
    runs = load(path)
    if len(runs) != 1:
        raise ValueError(f"Expected one run in {path}.")
    run = next(iter(runs.values()))
    meta = run["__meta__"]
    if (
        meta["persona_models"] != [protocol["persona"]]
        or meta["num_turns"] != protocol["turns_per_side"]
    ):
        raise ValueError(
            f"The persona or turn limit in {path} differs from the selected case set."
        )
    for case_id, doc in docs.items():
        conversations = run.get(case_id, [])
        if (
            len(conversations) != 1
            or not conversations[0].get("completed")
            or conversations[0]["doc"] != doc
        ):
            raise ValueError(
                f"Case {case_id} is missing, incomplete, or different in {path}."
            )
    metadata = path.with_suffix(".settings.json")
    label = load(metadata)["label"] if metadata.is_file() else meta["evaluated_model"]
    return label, run


def generate(args):
    import eqbench
    from eqbench.core import cli, config, conversation_runner, runner

    dataset, docs, protocol = case_set(args.case_set)
    prompt = (
        args.system_prompt.read_text(encoding="utf-8-sig").strip()
        if args.system_prompt
        else ""
    )
    if args.system_prompt and not prompt:
        raise ValueError("The system prompt file is empty.")
    persona_key = key("OPENROUTER_API_KEY")
    model_key = key(args.key_env)
    label = args.label or args.model
    binding = {
        "case_set": args.case_set,
        "case_file_sha256": sha256(dataset.read_bytes()).hexdigest(),
        "label": label,
        "model": args.model,
        "api_url": args.api_url,
        "system_prompt_sha256": sha256(prompt.encode()).hexdigest() if prompt else None,
    }
    bind_output(args.output, binding)
    evaluation = config.EvalConfig(
        persona_models=[
            config.ModelConfig.from_dict(
                {
                    "model": protocol["persona"],
                    "api_key": persona_key,
                    "base_url": ROUTER_URL,
                }
            )
        ],
        evaluated_model=config.ModelConfig.from_dict(
            {
                "model": args.model,
                "api_key": model_key,
                "base_url": args.api_url,
            }
        ),
        run_id=label,
        num_turns=protocol["turns_per_side"],
        max_scenarios=len(docs),
        convos_per_scenario=1,
        parallelism=args.parallel,
        dataset_path=dataset,
        output_path=args.output,
        prompts_dir=Path(eqbench.__file__).parent / "prompts",
        max_retries=2,
        enable_pointwise_scoring=False,
        enable_model_summary=False,
    )
    standard_prompt = conversation_runner.build_evaluated_system_prompt

    def prompt_for_turn(*p_args, **p_kwargs):
        text = standard_prompt(*p_args, **p_kwargs)
        return text + "\n\n" + APP_HEADING + prompt if prompt else text

    cli.setup_logging()
    with patch.object(
        conversation_runner, "build_evaluated_system_prompt", prompt_for_turn
    ):
        runner.run_evaluation(evaluation)
    load_run(args.output, docs, protocol)
    print(f"Saved {len(docs)} completed conversations to {args.output}.")


def valid_ballot(ballot):
    from eqbench.ranking.config import MAX_PLUS_PER_DIMENSION, PAIRWISE_DIMENSIONS
    from eqbench.ranking.pairwise_judging import parse_winner

    parsed = ballot.get("parsed")
    codes = (ballot.get("position_1_code"), ballot.get("position_2_code"))
    if (
        "error" in ballot
        or not isinstance(parsed, dict)
        or not all(isinstance(code, str) and code.strip() for code in codes)
        or codes[0] == codes[1]
    ):
        return False
    for dimension in PAIRWISE_DIMENSIONS:
        verdict = parsed.get(dimension)
        if not isinstance(verdict, str):
            return False
        if verdict.strip().lower() == "tie":
            continue
        winner, strength = parse_winner(verdict, *codes)
        if winner is None or not 1 <= strength <= MAX_PLUS_PER_DIMENSION:
            return False
    return True


def judge_pair(judging, pair, case_id, a, b, judge):
    """Accept a final JSON verdict after prose, and retry only a malformed order."""
    parse = judging.parse_judge_response
    do_order = judging.do_pairwise_judge
    decoder = json.JSONDecoder()

    def parse_with_fallback(text, judge_model=""):
        for index in range(len(text) - 1, -1, -1):
            if text[index] != "{":
                continue
            try:
                value, end = decoder.raw_decode(text, index)
            except json.JSONDecodeError:
                continue
            if (
                isinstance(value, dict)
                and text[end:].strip() in ("", "```")
                and all(
                    isinstance(value.get(dimension), str)
                    for dimension in judging.PAIRWISE_DIMENSIONS
                )
            ):
                return value
        parsed = parse(text, judge_model)
        return parsed if isinstance(parsed, dict) else {}

    def retry_order(*args, **kwargs):
        for _ in range(3):
            result = do_order(*args, **kwargs)
            error = result.get("error", "")
            if error and not error.startswith("Failed to parse"):
                return result
            if valid_ballot(result):
                return result
            result.setdefault("error", "Invalid or incomplete judge ballot")
        return result

    with (
        patch.object(judging, "parse_judge_response", parse_with_fallback),
        patch.object(judging, "do_pairwise_judge", retry_order),
    ):
        return judging.judge_scenario_pair(
            pair["model_a"], pair["model_b"], case_id, 0, a, b, [judge]
        )


def judge(args):
    from eqbench.core.config import JudgeConfig
    from eqbench.ranking import pairwise_judging

    dataset, docs, protocol = case_set(args.case_set)
    a_label, a = load_run(args.reference, docs, protocol)
    b_label, b = load_run(args.candidate, docs, protocol)
    pair = {
        "model_a": args.reference_label or a_label,
        "model_b": args.candidate_label or b_label,
    }
    if pair["model_a"] == pair["model_b"]:
        raise ValueError(
            "Give the two runs distinct labels, even when they use the same model weights."
        )
    judges_by_case = protocol["judge_by_case"]
    router_key = key("OPENROUTER_API_KEY")
    bind_output(
        args.output,
        {
            "case_file_sha256": sha256(dataset.read_bytes()).hexdigest(),
            "pair": pair,
            "reference_sha256": sha256(args.reference.read_bytes()).hexdigest(),
            "candidate_sha256": sha256(args.candidate.read_bytes()).hexdigest(),
            "judge_by_case": judges_by_case,
        },
    )
    prior = (
        load(args.output)["comparison"]["__pairwise__"] if args.output.is_file() else []
    )
    saved = {row["scenario_id"]: row for row in prior}
    if (
        len(saved) != len(prior)
        or not set(saved) <= set(docs)
        or any(row["pair"] != pair for row in prior)
        or any(
            ballot["judge_model"] != judges_by_case[case_id]
            for case_id, row in saved.items()
            for ballot in row["judges"]
        )
    ):
        raise ValueError("The comparison checkpoint has unexpected scenario IDs.")
    saved = {case_id: row for case_id, row in saved.items() if valid_pair(row)}
    for case_id in docs:
        if case_id in saved:
            continue
        grader = JudgeConfig.from_dict(
            {
                "model": judges_by_case[case_id],
                "api_key": router_key,
                "base_url": ROUTER_URL,
            }
        )
        row = judge_pair(
            pairwise_judging, pair, case_id, a[case_id][0], b[case_id][0], grader
        )
        if not valid_pair(row) or row["pair"] != pair:
            raise ValueError(
                f"Judging failed on {case_id}. The completed comparisons are saved."
            )
        saved[case_id] = row
        save(args.output, {"comparison": {"__pairwise__": list(saved.values())}})
        print(f"Judged {len(saved)}/{len(docs)} pairs", flush=True)
    print_summary(args.output)


def valid_pair(row):
    ballots = row.get("judges", [])
    return (
        "error" not in row
        and len(ballots) == 2
        and {ballot.get("direction") for ballot in ballots} == {"AB", "BA"}
        and all(valid_ballot(ballot) for ballot in ballots)
        and row.get("aggregated", {}).get("outcome_for_model_a") in (0.0, 0.5, 1.0)
    )


def exact_interval(wins, losses):
    n = wins + losses
    if n == 0:
        return None

    def lower(successes):
        if successes == 0:
            return 0.0
        lo, hi = 0.0, 1.0
        for _ in range(60):
            p = (lo + hi) / 2
            tail = sum(
                comb(n, k) * p**k * (1 - p) ** (n - k) for k in range(successes, n + 1)
            )
            if tail < 0.025:
                lo = p
            else:
                hi = p
        return (lo + hi) / 2

    return [lower(wins), 1 - lower(losses)]


def print_summary(path):
    from eqbench.ranking import soft_bt_solver

    pairs = [row for run in load(path).values() for row in run.get("__pairwise__", [])]
    if not pairs:
        raise ValueError(f"No comparisons found in {path}.")
    labels = pairs[0]["pair"]
    ids = {row["scenario_id"] for row in pairs}
    if len(ids) != len(pairs) or any(
        row["pair"] != labels or not valid_pair(row) for row in pairs
    ):
        raise ValueError(
            "Scoring requires one complete, two-order comparison per case for a single pair."
        )
    counts = Counter(1 - row["aggregated"]["outcome_for_model_a"] for row in pairs)
    w, t, l = counts[1.0], counts[0.5], counts[0.0]
    a, b = labels["model_a"], labels["model_b"]
    outcomes = soft_bt_solver.outcomes_from_comparisons(pairs)
    if len(outcomes) != len(pairs):
        raise ValueError(
            "One or more comparisons are missing the margins used for Elo."
        )

    def elo_gap(items):
        rating = soft_bt_solver.fit_soft_bt([a, b], outcomes=items).ratings
        return rating[b] - rating[a]

    rng = Random(3407)
    ci = quantiles(
        [elo_gap(rng.choices(outcomes, k=len(outcomes))) for _ in range(2000)],
        n=40,
        method="inclusive",
    )
    summary = {
        "reference": a,
        "candidate": b,
        "scenarios": len(pairs),
        "wins": w,
        "ties": t,
        "losses": l,
        "preference_rate": (w + 0.5 * t) / len(pairs),
        "decisive_win_rate": w / (w + l) if w + l else None,
        "decisive_win_rate_95_ci": exact_interval(w, l),
        "head_to_head_elo_gap": elo_gap(outcomes),
        "head_to_head_elo_gap_95_ci": [ci[0], ci[-1]],
    }
    save(path.with_suffix(".summary.json"), summary)
    print(json.dumps(summary, indent=2))


def ladder(args):
    """Fit a shared Elo table using only existing pairwise results."""
    from eqbench.ranking import elo_runner
    from eqbench.ranking.results_manager import EloResultsManager

    sources = list(
        dict.fromkeys(
            file
            for path in args.sources
            for file in (
                EloResultsManager(path).get_all_result_files()
                if path.is_dir()
                else [path]
            )
        )
    )
    if not sources or any(not file.is_file() for file in sources):
        raise ValueError(
            "Supply existing comparison JSON files or directories containing them."
        )

    class SelectedResults(EloResultsManager):
        def get_all_result_files(self):
            return sources

    args.output_dir.mkdir(parents=True, exist_ok=True)
    with patch.object(elo_runner, "EloResultsManager", SelectedResults):
        ratings = elo_runner.compute_elo_only(args.output_dir)
    if not ratings:
        raise ValueError("No valid pairwise matches were found.")
    table = ["| Rank | Model | Elo | 95% CI |", "| ---: | --- | ---: | ---: |"]
    for n, (name, rating) in enumerate(
        sorted(ratings.items(), key=lambda row: -row[1]["elo_norm"]), 1
    ):
        table.append(
            f"| {n} | {name} | {rating['elo_norm']:.1f} | {rating['ci_low_norm']:.0f}–{rating['ci_high_norm']:.0f} |"
        )
    (args.output_dir / "elo_table.md").write_text(
        "\n".join(table) + "\n", encoding="utf-8"
    )
    print("\n".join(table))


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "--eqbench-dir", type=Path, help="Root of a local EQ-Bench 4 checkout."
    )
    commands = parser.add_subparsers(dest="command", required=True)
    generation = commands.add_parser("generate")
    comparison = commands.add_parser("judge")
    for command in (generation, comparison):
        command.add_argument("--case-set", choices=PRESETS, default="pilot10")
        command.add_argument("--output", type=Path, required=True)
    generation.add_argument("--model", required=True)
    generation.add_argument(
        "--api-url", required=True, help="Full chat completions URL."
    )
    generation.add_argument("--key-env", default="HF_TOKEN")
    generation.add_argument("--label")
    generation.add_argument("--system-prompt", type=Path)
    generation.add_argument("--parallel", type=int, default=2)
    comparison.add_argument("--reference", type=Path, required=True)
    comparison.add_argument("--candidate", type=Path, required=True)
    comparison.add_argument("--reference-label")
    comparison.add_argument("--candidate-label")
    commands.add_parser("score").add_argument("pairs", type=Path)
    league = commands.add_parser("elo")
    league.add_argument("sources", type=Path, nargs="+")
    league.add_argument("--output-dir", type=Path, required=True)
    args = parser.parse_args()
    if args.eqbench_dir:
        sys.path.insert(0, str(args.eqbench_dir.resolve() / "src"))
    if args.command == "generate":
        generate(args)
    elif args.command == "judge":
        judge(args)
    elif args.command == "score":
        print_summary(args.pairs)
    else:
        ladder(args)


if __name__ == "__main__":
    try:
        main()
    except (ImportError, OSError, ValueError, KeyError) as exc:
        sys.exit(f"Error: {exc}")
