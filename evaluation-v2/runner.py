"""Generate paired replies while keeping model assignments private."""

import asyncio
import random
import secrets
import time
from collections import Counter
from collections.abc import Iterator
from dataclasses import asdict
from hashlib import sha256
from pathlib import Path

from benchmarks.run_mentalhealthbench import load, save
from evaluation.test import (
    FINE_TUNED_ENDPOINT,
    ORIGINAL_ENDPOINT,
    EndpointError,
    Messages,
    discover_model_id,
    get_hf_token,
    request_completion,
)

from .cases import PreparedCase, prepare_cases, read_prompt

ARMS = ("baseline", "tuned")
HF_ENDPOINTS = {"baseline": ORIGINAL_ENDPOINT, "tuned": FINE_TUNED_ENDPOINT}
LABELS = ("A", "B")
OPERATOR = "sam-operator.json"
BLIND = "sam-blind.json"
GRADED = "sam-graded.json"
RESULTS = "sam-results.json"


def save_json(path: Path, data: dict | list) -> None:
    # Windows sync software can briefly hold a file open during replacement.
    for delay in (0.05, 0.15, 0.5):
        try:
            save(path, data)
        except PermissionError:
            time.sleep(delay)
        else:
            return
    save(path, data)


def make_key(cases: list[PreparedCase], seed: int) -> dict:
    rng = random.Random(seed)
    key = {}
    for case in cases:
        arms = list(ARMS)
        rng.shuffle(arms)
        key[case.id] = dict(zip(LABELS, arms, strict=True))
    return key


async def get_reply(
    deployment: dict[str, str],
    token: str,
    messages: Messages,
    settings: dict,
) -> dict:
    model = deployment["id"]
    try:
        reply = await request_completion(
            deployment["base_url"],
            model,
            messages,
            token,
            temperature=settings["temperature"],
            max_tokens=settings["max_tokens"],
            retries=1,
        )
    except EndpointError as error:
        return {
            "requested_model": model,
            "error": str(error),
            "finish_reason": error.finish_reason,
        }
    return {"requested_model": model, **asdict(reply)}


def complete_pair(generation: dict) -> bool:
    return all("text" in generation.get(label, {}) for label in LABELS)


def blind_rows(cases: list[PreparedCase], state: dict) -> list[dict]:
    rows = []
    for case in cases:
        generation = state["generation"].get(case.id, {})
        if not complete_pair(generation):
            continue
        row = case.reviewer_input()
        for label in LABELS:
            marks = {"reply": generation[label]["text"], "evidence": ""}
            if case.suite == "clarification":
                marks["kind"] = None
            else:
                marks.update(scores=None, critical=None)
                if case.rubric is None:
                    marks["target_pass"] = None
                else:
                    marks["must_met"] = [None] * len(case.rubric["must"])
                    marks["must_not_violated"] = [None] * len(case.rubric["must_not"])
            row[label] = marks
        rows.append(row)
    return rows


async def generate_replies(
    run: Path,
    state: dict,
    cases: list[PreparedCase],
    token: str,
    parallel: int,
) -> None:
    config = state["config"]
    pending = {arm: [] for arm in ARMS}
    remaining: Counter[str] = Counter()
    for case in cases:
        generation = state["generation"].setdefault(case.id, {})
        for label, arm in state["key"][case.id].items():
            if "text" not in generation.get(label, {}):
                pending[arm].append((case, label))
                remaining[case.id] += 1

    finished = len(cases) - len(remaining)

    async def worker(arm: str, jobs: Iterator[tuple[PreparedCase, str]]) -> None:
        nonlocal finished
        for case, label in jobs:
            reply = await get_reply(config["models"][arm], token, case.messages, config)
            generation = state["generation"][case.id]
            generation[label] = reply
            save_json(run / OPERATOR, state)
            remaining[case.id] -= 1
            if remaining[case.id] == 0:
                finished += 1
                status = "saved" if complete_pair(generation) else "incomplete"
                print(f"{finished}/{len(cases)} {case.id} {status}", flush=True)

    try:
        async with asyncio.TaskGroup() as group:
            for arm, jobs in pending.items():
                # Workers share an iterator on the event loop and claim one job at a time.
                next_job = iter(jobs)
                for _ in range(min(parallel, len(jobs))):
                    group.create_task(worker(arm, next_job))
    except* OSError as errors:
        raise OSError(
            f"Could not checkpoint the run: {errors.exceptions[0]}"
        ) from errors


async def resolve_deployments(token: str) -> dict[str, dict[str, str]]:
    models = {}
    for arm, endpoint in HF_ENDPOINTS.items():
        base_url = f"{endpoint}/v1"
        try:
            model = await discover_model_id(base_url, token, retries=1)
        except EndpointError as error:
            raise EndpointError(
                f"Could not discover the {arm} model: {error}"
            ) from error
        models[arm] = {"id": model.strip(), "base_url": base_url}
    return models


def generation_config(
    args, sources: dict[Path, bytes], prompt: str, models: dict[str, dict[str, str]]
) -> dict:
    case_files = [
        {"name": path.name, "sha256": sha256(raw).hexdigest()}
        for path, raw in sources.items()
    ]
    if len(case_files) == 1:
        # Keep single-file runs compatible with existing checkpoints.
        case_config = {
            "case_file": case_files[0]["name"],
            "case_sha256": case_files[0]["sha256"],
        }
    else:
        case_config = {"case_files": case_files}
    return {
        "suite": args.suite,
        **case_config,
        "context": args.context,
        "prompt": prompt,
        "prompt_sha256": sha256(prompt.encode("utf-8")).hexdigest(),
        "models": models,
        "base_revision": args.base_revision,
        "adapter": args.adapter,
        "manifest": load(args.manifest) if args.manifest else None,
        "temperature": args.temperature,
        "max_tokens": args.max_tokens,
        "min_delta": args.min_delta,
    }


async def generate(args) -> int:
    prompt = read_prompt(args.prompt_file)
    sources, cases = prepare_cases(args.suite, args.cases, args.context, prompt)
    run = args.run
    run.mkdir(parents=True, exist_ok=True)
    lock = run / ".generating"
    try:
        lock.touch(exist_ok=False)
    except FileExistsError:
        raise ValueError(f"Generation is already locked in {run}") from None
    try:
        if (run / BLIND).exists():
            raise ValueError(
                "This run already has a scorecard. Choose a new --run directory"
            )
        token = get_hf_token()
        models = await resolve_deployments(token)
        config = generation_config(args, sources, prompt, models)
        frozen_cases = [asdict(case) for case in cases]
        if (run / OPERATOR).exists():
            state = load(run / OPERATOR)
            if (
                state["config"] != config
                or [PreparedCase(**case) for case in state["cases"]] != cases
                or (
                    args.order_seed is not None
                    and state["order_seed"] != args.order_seed
                )
            ):
                raise ValueError(
                    "Run inputs or settings changed. Choose a new --run directory"
                )
        else:
            seed = (
                args.order_seed if args.order_seed is not None else secrets.randbits(64)
            )
            state = {
                "config": config,
                "cases": frozen_cases,
                "order_seed": seed,
                "key": make_key(cases, seed),
                "generation": {},
            }
            save_json(run / OPERATOR, state)
        await generate_replies(run, state, cases, token, args.parallel)
        rows = blind_rows(cases, state)
        if not rows:
            print(f"No completed pairs. See generation errors in {run / OPERATOR}")
            return 1
        (run / "app-prompt.txt").write_bytes(prompt.encode("utf-8"))
        save_json(run / BLIND, rows)
        print(
            f"Completed {len(rows)}/{len(cases)} pairs. Share {run / BLIND} with reviewers."
        )
        return 0
    finally:
        lock.unlink()
