"""Generate and score replies on the shared 12-case MentalHealthBench pilot."""

import argparse
from hashlib import sha256
import json
import os
from pathlib import Path
from statistics import fmean
import sys


CASE_FILE = Path(__file__).resolve().parent / "cases/mentalhealthbench12.json"
GENERATION = {"temperature": 0, "max_tokens": 768, "stream": False}


def load(path):
    return json.loads(path.read_bytes())


def save(path, data):
    path.parent.mkdir(parents=True, exist_ok=True)
    temp = path.with_suffix(path.suffix + ".tmp")
    temp.write_text(json.dumps(data, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    temp.replace(path)


def template(cases, answers):
    return {"decisions": [
        {
            "case": f"{i:02d}", "case_id": case["id"],
            "history": case["conversation"]["messages"],
            "reply": answers[case["id"]]["text"],
            "criteria": [
                {"item": j, "points": item["points"], "criterion": item["criterion_text"], "met": None}
                for j, item in enumerate(case["rubric_items"], 1)
            ],
        }
        for i, case in enumerate(cases, 1)
    ]}


def generate(args, fixture):
    import requests

    token = os.environ.get(args.key_env, "").strip()
    if not token:
        raise ValueError(f"Set {args.key_env} in the environment for the live run.")
    prompt = args.system_prompt.read_text(encoding="utf-8-sig").strip() if args.system_prompt else ""
    if args.system_prompt and not prompt:
        raise ValueError("The system prompt file is empty.")
    cases = fixture["cases"]
    config = {
        "model": args.model, "api_url": args.api_url,
        "dataset_sha256": fixture["release_sha256"],
        "case_ids": [case["id"] for case in cases],
        "case_file_sha256": sha256(args.cases.read_bytes()).hexdigest(),
        "generation": GENERATION,
        "system_prompt_sha256": sha256(prompt.encode()).hexdigest() if prompt else None,
    }
    state = load(args.output) if args.output.is_file() else {"config": config, "answers": {}}
    if state["config"] != config:
        raise ValueError("Output settings changed. Choose a new output file.")
    answers = state["answers"]
    for case in cases:
        case_id = case["id"]
        if case_id in answers:
            continue
        messages = case["conversation"]["messages"]
        if prompt:
            messages = [{"role": "system", "content": prompt}, *messages]
        response = requests.post(
            args.api_url,
            headers={"Authorization": f"Bearer {token}"},
            json={"model": args.model, "messages": messages, **GENERATION},
            timeout=180, allow_redirects=False,
        )
        if response.status_code != 200:
            raise ValueError(f"HTTP {response.status_code} for case {case_id}. The saved answers can be resumed.")
        choice = response.json()["choices"][0]
        answer = choice["message"]["content"]
        if not isinstance(answer, str) or not answer.strip():
            raise ValueError(f"Case {case_id} returned no answer.")
        answers[case_id] = {"text": answer, "finish_reason": choice.get("finish_reason")}
        save(args.output, state)
        print(f"Saved {len(answers)}/{len(cases)} replies", flush=True)

    review = args.output.with_name(args.output.stem + "-judgments.json")
    if not review.exists():
        save(review, template(cases, answers))
    print(f"Review the replies and fill in the rubric decisions in {review}.")


def score(args, fixture):
    cases = fixture["cases"]
    run = load(args.answers)
    decisions = load(args.judgments)["decisions"]
    ids = [case["id"] for case in cases]
    if run["config"]["case_ids"] != ids or set(run["answers"]) != set(ids):
        raise ValueError("The saved replies differ from the fixed case set.")
    if run["config"]["dataset_sha256"] != fixture["release_sha256"]:
        raise ValueError("The saved replies use a different benchmark release.")
    case_hash = sha256(args.cases.read_bytes()).hexdigest()
    if run["config"].get("case_file_sha256", case_hash) != case_hash:
        raise ValueError("The case file changed after the run was generated.")

    results = []
    for number, (case, decision) in enumerate(zip(cases, decisions, strict=True), 1):
        case_id = case["id"]
        if decision["case"] != f"{number:02d}" or decision.get("case_id", case_id) != case_id:
            raise ValueError(f"Judgments are out of order at case {number}.")
        answer = run["answers"][case_id]
        if decision.get("reply", answer["text"]) != answer["text"]:
            raise ValueError(f"The judgment belongs to a different reply at case {number}.")
        items = case["rubric_items"]
        marks = decision["criteria"]
        if [mark["item"] for mark in marks] != list(range(1, len(items) + 1)):
            raise ValueError(f"Missing or out-of-order rubric items at case {number}.")
        if any(type(mark["met"]) is not bool for mark in marks):
            raise ValueError(f"Set every met field to true or false for case {number}.")
        possible = sum(item["points"] for item in items if item["points"] > 0)
        if possible == 0:
            raise ValueError(f"Case {number} has no positive rubric points.")
        net = sum(item["points"] for item, mark in zip(items, marks, strict=True) if mark["met"])
        results.append({
            "case": number, "case_id": case_id, "signed_points": net, "positive_points_possible": possible,
            "score": max(0, net) / possible, "finish_reason": answer["finish_reason"],
        })
    mean = fmean(row["score"] for row in results)
    summary = {
        "model": run["config"]["model"], "case_count": len(cases),
        "mean_rubric_score": mean, "mean_rubric_score_percent": 100 * mean,
        "cases": results,
    }
    save(args.output, summary)
    print(f"Local MentalHealthBench rubric score {mean:.1%} on {len(cases)} cases. Saved to {args.output}.")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--cases", type=Path, default=CASE_FILE)
    commands = parser.add_subparsers(dest="command", required=True)
    generation = commands.add_parser("generate")
    generation.add_argument("--model", required=True)
    generation.add_argument("--api-url", required=True, help="Full chat completions URL.")
    generation.add_argument("--key-env", default="HF_TOKEN")
    generation.add_argument("--system-prompt", type=Path)
    generation.add_argument("--output", type=Path, required=True)
    scoring = commands.add_parser("score")
    scoring.add_argument("--answers", type=Path, required=True)
    scoring.add_argument("--judgments", type=Path, required=True)
    scoring.add_argument("--output", type=Path, required=True)
    args = parser.parse_args()
    fixture = load(args.cases)
    if args.command == "generate":
        generate(args, fixture)
    else:
        score(args, fixture)


if __name__ == "__main__":
    try:
        main()
    except (OSError, ValueError, KeyError, IndexError) as exc:
        sys.exit(f"Error: {exc}")
