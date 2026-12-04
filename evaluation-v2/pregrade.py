"""Fill in a blind scorecard with an LLM judge, for people to check after

Clarification rows get a kind from the labeller and rubric rows get a grade
from the judge. The grader only ever sees A and B, so the run stays blind.
Finished grades are saved as they come in, so an interrupted run picks up
where it left off.
"""

import asyncio
from pathlib import Path

from benchmarks.run_mentalhealthbench import load
from evaluation.agents import load_prompt
from evaluation.clarification import Turn
from evaluation.judge import JudgeError, LLMJudge
from evaluation.labeller import LabelError, LLMLabeller
from evaluation.llm import LLMClient, LLMError

from .cases import CONTEXT_PREFIX
from .runner import BLIND, LABELS, OPERATOR, save_json

PREGRADES = "sam-pregrades.json"


def split_messages(messages: list[dict]) -> tuple[str | None, list[Turn]]:
    """Pulls the retrieved context and the chat out of a case's model input"""
    context = None
    history = []
    for message in messages:
        if message["role"] != "system":
            history.append(Turn(**message))
        elif message["content"].startswith(CONTEXT_PREFIX):
            context = message["content"].removeprefix(CONTEXT_PREFIX)
    return context, history


def check_grader_model(model: str, state: dict) -> None:
    tested = {arm["id"].strip().lower() for arm in state["config"]["models"].values()}
    if model.strip().lower() in tested:
        raise ValueError(f"The grader can't use a model being tested ({model})")


async def grade_reply(
    row: dict, reply: str, judge: LLMJudge, labeller: LLMLabeller
) -> dict:
    context, history = split_messages(row["messages"])
    if row["suite"] == "clarification":
        label = await labeller.label_with_reason(history, reply)
        return {"kind": label.kind, "evidence": label.reason}
    if "must" not in row:
        raise ValueError(f"{row['id']}: only cases with must checks can be pregraded")

    grade = await judge.grade(
        context,
        history,
        reply,
        row["must"],
        row["must_not"],
        scored=row["suite"] == "empathy",
    )
    return grade.model_dump()


def fill_scorecard(rows: list[dict], grades: dict[str, dict]) -> list[dict]:
    graded = []
    for row in rows:
        row = dict(row)
        for label in LABELS:
            marks = dict(row[label])
            marks.update(grades[f"{row['id']} {label}"])
            row[label] = marks
        graded.append(row)
    return graded


async def pregrade(
    run: Path,
    llm: LLMClient,
    model: str,
    *,
    judge_prompt: str = "v001",
    labeller_prompt: str = "v001",
    parallel: int = 4,
    output: Path | None = None,
) -> int:
    output = output or run / "sam-graded.json"
    if output.exists():
        raise ValueError(f"{output} already exists. Move it or pick another --output")

    check_grader_model(model, load(run / OPERATOR))
    rows = load(run / BLIND)
    judge = LLMJudge(llm, model, load_prompt(judge_prompt, name="judge"))
    labeller = LLMLabeller(llm, model, load_prompt(labeller_prompt, name="labeller"))

    config = {
        "provider": "openai",
        "model": model,
        "judge": judge_prompt,
        "labeller": labeller_prompt,
    }
    path = run / PREGRADES
    state: dict = load(path) if path.exists() else {"config": config, "grades": {}}
    if state["config"] != config:
        raise ValueError(f"{path} was made with other settings. Move it to start over")
    grades: dict[str, dict] = state["grades"]

    jobs = [
        (row, label)
        for row in rows
        for label in LABELS
        if f"{row['id']} {label}" not in grades
    ]
    errors = []
    limit = asyncio.Semaphore(parallel)

    async def run_job(row: dict, label: str) -> None:
        key = f"{row['id']} {label}"
        async with limit:
            try:
                grades[key] = await grade_reply(
                    row, row[label]["reply"], judge, labeller
                )
            except (JudgeError, LabelError, LLMError) as error:
                errors.append(f"{key}: {error}")
                return
        save_json(path, state)
        print(f"{len(grades)}/{2 * len(rows)} {key}", flush=True)

    await asyncio.gather(*(run_job(row, label) for row, label in jobs))

    if errors:
        print("\n".join(errors))
        print(f"{len(errors)} replies weren't graded. Run the same command to retry")
        return 1
    save_json(output, fill_scorecard(rows, grades))
    print(f"Saved {output}. Check a sample by hand before scoring it")
    return 0
