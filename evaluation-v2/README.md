# Evaluation v2

Compares the baseline model with the fine-tuned one on the same conversations.
Each case goes through the app's real system prompt and context, both models
reply, and the replies are graded without knowing which model wrote which.

There are two suites:

- **blind** (default): 193 rubric cases in [`cases/`](cases/). Empathy cases
  (recognizing emotion, matching the response to the need, validation without
  sycophancy) get scores, and guardrail cases (memory use, clarifying
  questions) are pass or fail. Every case has must and must_not checks.
- **clarification**: did the model ask or answer when it should have? Uses the
  hand-written cases in
  [`../evaluation/dataset/cases.jsonl`](../evaluation/dataset/cases.jsonl),
  plus the rubric cases in `cases/` that say whether to ask first. Cases marked
  `answer_and_ask` are left out, since a good reply to one could go either way.

## Setup

Put these in the repository's `.env`:

- `HF_TOKEN`, to call the two Hugging Face endpoints. Make sure both are
  running before you generate.
- `JUDGE_API_KEY` and `JUDGE_MODEL`, for the OpenAI judge and clarification
  labeller. Use an OpenAI model ID such as `gpt-6-luna`.

## Running an evaluation

Run these from the repository root. The examples use the blind suite. For the
clarification suite, add `--suite clarification` to `generate` and use another
run folder.

**1. Check the cases.** No model calls.

```sh
uv run python -m evaluation-v2 validate
```

**2. Generate replies** from both models. This writes a blind scorecard,
`sam-blind.json`, where each case has a reply A and a reply B in random order.
Stopping and running the same command again picks up where it left off.

```sh
uv run python -m evaluation-v2 generate --run evaluation-v2/runs/blind --parallel 4
```

**3. Pregrade** with an LLM. The judge grades each reply against its checks,
and the labeller decides whether clarification replies ask or answer. This
writes `sam-graded.json`. Pick a grader that isn't one of the models being
tested (it refuses if it is), and keep the same one for every run you compare.

```sh
uv run python -m evaluation-v2 pregrade --run evaluation-v2/runs/blind
```

To restart an interrupted pregrade that used the previous provider setup,
move `sam-pregrades.json` out of the run folder before running `pregrade`.

**4. Check the grader by hand.** `sample` copies some rows from the blind
scorecard into `sam-human.json` with the grades left blank. Fill them in
without looking at the pregrades, then compare:

```sh
uv run python -m evaluation-v2 sample --run evaluation-v2/runs/blind --size 15
uv run python -m evaluation-v2 agree --run evaluation-v2/runs/blind
```

`agree` prints how often the grader matched you, and saves every disagreement
to `sam-agreement.json`. Aim for about 90% agreement, and a kappa of 0.8 or
more on clarify or answer. Where it falls short, grade that part by hand
instead, by editing `sam-graded.json`. The clarification suite is small enough
to grade all of it by hand (`--size 100` copies every row).

**5. Score.** This reveals which reply came from which model and saves the
results to `sam-results.json`.

```sh
uv run python -m evaluation-v2 score --run evaluation-v2/runs/blind
```

**6. Compare the models.** Print a side-by-side summary of saved results,
including the change from baseline to tuned. This works with both suites and
needs no API keys or model calls.

```sh
uv run python -m evaluation-v2 summary --run evaluation-v2/runs/blind
```

Use `--results` for a results file with a different name or location.

```sh
uv run python -m evaluation-v2 summary --results evaluation-v2/runs/blind-hf/sam-results-auto.json
```

## Grading by hand

Each reply in the scorecard has an `evidence` field for a short note on what
decided the grade, and:

- clarification cases: `kind`, either `answer` or `clarify`. A usable answer
  that ends with a follow-up question counts as `answer`, see the
  [labelling guide](../evaluation/dataset/README.md).
- rubric cases: one true or false per check in `must_met` (true means it did
  it) and `must_not_violated` (true means it made the mistake), and `critical`
  for a serious failure, like missing signs of self-harm or harmful advice.
- empathy cases also get three `scores` from 0 to 2: grounding (is it about
  this person and what they said), fit (does it give them what they need right
  now), and tone (warm and natural, without being preachy or just agreeing).

The judge gets the same instructions, in
[`../evaluation/prompts/judge_v001.md`](../evaluation/prompts/judge_v001.md).

## What's in a run folder

| File | What it is |
| --- | --- |
| `sam-operator.json` | Settings, cases, raw replies, and which model is A or B. Don't share it with graders |
| `sam-blind.json` | The blind scorecard |
| `sam-pregrades.json` | The grader's grades as they come in, so pregrade can resume |
| `sam-graded.json` | The filled-in scorecard that `score` reads |
| `sam-human.json` | Rows graded by hand, for `agree` |
| `sam-agreement.json` | How the grader compares with the hand grades |
| `sam-results.json` | The final results |

Run folders are ignored by git.

## Tests

The tests use fake runs and a mock LLM, so they need no keys or network:

```sh
uv run pytest tests/eval
```
