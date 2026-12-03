# Eval harness

Measures how well a clarification agent decides between **asking a clarifying
question** and **answering**, and whether asking improves the final answer.
The same harness is used to iterate on prompts and, later, to compare
fine-tuned models against prompted ones.

## The contract

Every agent under test implements `Agent` from
[`clarification`](clarification/types.py):

```python
reply = await agent.respond(history)
reply.kind  # "clarify" or "answer"
reply.content  # the clarifying question, or the answer
```

The interface lives in `clarification/` rather than here so the backend's
Clarification Service can use it too.

## Layout

- `llm.py`: LLM access. Which model and provider get called is set in `.env`
  (see `.env.example`), so switching models never needs a code change
- `mock.py`: fake LLM client for tests, so nothing hits the network
- `dataset_loader.py`: test case format and checker for dataset files. See the
  [labelling guide](dataset/README.md) and [test cases](dataset/cases.jsonl).
- `replay.py`: plays a test case back like a chat, one message per key press,
  then shows its labels (`uv run python -m evaluation.replay 3`)
- `agents.py`: the agents under test. `AlwaysAnswerAgent` and `AlwaysAskAgent`
  are baselines at either end of the clarify/answer range, and a real agent
  has to beat both. `PromptedAgent` sends the conversation to a model with a
  versioned prompt, and a labeller decides whether its plain text reply asks
  or answers. Each agent has an `info` with what a run should record about it
- `labeller.py`: `LLMLabeller` asks a separate, fixed model whether a reply
  asks or answers, following the mixed replies rule in the labelling guide. It
  never uses the model being tested
- `judge.py`: `LLMJudge` grades a reply against a case's must and must_not
  checks, and scores grounding, fit and tone from 0 to 2. Its grades have the
  same fields as an evaluation-v2 scorecard
- `test.py`: calls the baseline and fine-tuned Hugging Face endpoints, which
  evaluation-v2 uses to generate replies. Needs `HF_TOKEN` in `.env`

## Running evaluations

Runs, grading and scores happen in [`../evaluation-v2`](../evaluation-v2/),
which compares the baseline and fine-tuned models through the app's real
prompt. It uses the cases, labeller and judge from here. See its README for the
steps, including checking the labeller and judge against hand grades.

Tests live in [`../tests/eval`](../tests/eval/).

## Prompts

System prompts live in [`prompts`](prompts/), one file per version
(`clarifier_v001.md`, `clarifier_v002.md`, ...). To change a prompt, add a new
file with the next number instead of editing an old one, so a run's prompt
version always points to the exact text it used. `load_prompt("v001")` reads
one.

Other kinds of prompts follow the same rules, named `<name>_v001.md`, and are
loaded with `load_prompt("v001", name="labeller")`.

`clarifier_v001.md` is a copy of the system prompt the app uses today, so the
first runs measure what the app ships.

## Running against a real model

Fill in `PROVIDER`, `MODEL` and `LLM_API_KEY` in `../.env`, then:

```bash
uv run python -m evaluation.llm "hello"
```

This is a manual check only. Tests use the mock client and never call a real
model.

## Dependencies

The running app never imports this package. Eval-only dependencies go in the
`eval` dependency group in the root `../pyproject.toml`
(`uv add --group eval <package>`), not in `backend/requirements.txt`, so they
stay out of the backend Docker image.
