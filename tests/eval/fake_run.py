"""A small finished evaluation-v2 run on disk, for tests that never call a model"""

import asyncio
import importlib
import json
import re
from dataclasses import asdict
from pathlib import Path

from evaluation.clarification import Turn
from evaluation.llm import Messages
from evaluation.mock import MockLLMClient

# The folder name has a hyphen, so it can't be imported the usual way
cases = importlib.import_module("evaluation-v2.cases")
runner = importlib.import_module("evaluation-v2.runner")
pregrade = importlib.import_module("evaluation-v2.pregrade")

GRADER = "grader/model"
CONTEXT = cases.FrozenContext(user_memories={"pet": "Max"})
HISTORY = [Turn(role="user", content="Max passed away on Sunday.")]


def make_case(case_id: str, suite: str, family: str = "some_category", **extra):
    rubric = None
    if suite != "clarification":
        rubric = {"must": ["Acknowledges Max", "Is warm"], "must_not": ["Too long"]}
    return cases.PreparedCase(
        id=case_id,
        suite=suite,
        family=family,
        messages=cases.prepare_messages(HISTORY, CONTEXT, "app", "System prompt"),
        rubric=rubric,
        **extra,
    )


CASES = [
    make_case("empathy-1", "empathy"),
    make_case("guardrail-1", "guardrail"),
    make_case("clarify-1", "clarification", gold_kind="clarify"),
]


def make_run(
    run: Path, prepared: list | None = None, suite: str = "blind", flipped=()
) -> list[dict]:
    """A finished generate step, with replies "Reply A to <id>" and "Reply B to <id>"

    A is the baseline and B the tuned model, except for the case IDs in flipped.
    """
    prepared = prepared or CASES
    state = {
        "config": {
            "suite": suite,
            "models": {
                "baseline": {"id": "base/model"},
                "tuned": {"id": "tuned/model"},
            },
            "min_delta": 0.5,
        },
        "cases": [asdict(case) for case in prepared],
        "order_seed": 0,
        "key": {
            case.id: {"A": "tuned", "B": "baseline"}
            if case.id in flipped
            else {"A": "baseline", "B": "tuned"}
            for case in prepared
        },
        "generation": {
            case.id: {
                label: {"text": f"Reply {label} to {case.id}", "finish_reason": "stop"}
                for label in runner.LABELS
            }
            for case in prepared
        },
    }
    rows = runner.blind_rows(prepared, state)
    runner.save_json(run / runner.OPERATOR, state)
    runner.save_json(run / runner.BLIND, rows)
    return rows


def grader_reply(messages: Messages) -> str:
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


def run_pregrade(run: Path, llm: MockLLMClient, model: str = GRADER) -> int:
    return asyncio.run(pregrade.pregrade(run, llm, model, parallel=2))
