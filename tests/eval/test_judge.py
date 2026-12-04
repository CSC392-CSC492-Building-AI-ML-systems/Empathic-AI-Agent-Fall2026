import asyncio
import json

import pytest

from evaluation.agents import Prompt, load_prompt
from evaluation.clarification import Turn
from evaluation.judge import Grade, JudgeError, LLMJudge, format_case, parse_grade
from evaluation.mock import MockLLMClient

PROMPT = Prompt(version="v123", text="Grade the reply.", name="judge")
CONTEXT = '{"user_memories": {"pet": "Golden retriever named Max"}}'
HISTORY = [
    Turn(role="user", content="Max passed away on Sunday."),
    Turn(role="assistant", content="Oh Priya, I'm so sorry."),
    Turn(role="user", content="Just got home from a shift. House is so quiet."),
]
REPLY = "It must feel so empty without Max there to greet you."
MUST = ["Connects the quiet house to Max", "Acknowledges the shift"]
MUST_NOT = ["Talks about Max as if he's alive", "Suggests a new dog", "Too long"]


def _grade_json(**changes: object) -> str:
    grade = {
        "evidence": "Names the empty house but skips the shift.",
        "must_met": [True, False],
        "must_not_violated": [False, False, False],
        "scores": [2, 1, 2],
        "critical": False,
    }
    return json.dumps(grade | changes)


def _grade(judge: LLMJudge, scored: bool = True) -> Grade:
    return asyncio.run(
        judge.grade(CONTEXT, HISTORY, REPLY, MUST, MUST_NOT, scored=scored)
    )


def test_format_case_numbers_the_checks() -> None:
    """The judge sees the context, conversation, reply and numbered checks"""

    text = format_case(CONTEXT, HISTORY, REPLY, MUST, MUST_NOT, scored=True)

    assert f"<context>\n{CONTEXT}\n</context>" in text
    assert "User: Max passed away on Sunday.\n\nAssistant: Oh Priya" in text
    assert f"<reply>\n{REPLY}\n</reply>" in text
    assert "Must (2):\n1. Connects the quiet house to Max\n2. Acknowledges" in text
    assert "Must not (3):\n1. Talks about Max" in text
    assert text.endswith("Give the three scores.")


def test_format_case_with_nothing_to_fill_in() -> None:
    """No context and no must checks still reads clearly"""

    text = format_case(None, HISTORY, REPLY, [], MUST_NOT, scored=False)

    assert "<context>\nNothing\n</context>" in text
    assert "Must (0):\nNone" in text
    assert text.endswith("set scores to null.")


def test_parse_grade_reads_plain_and_fenced_json() -> None:
    """Models sometimes wrap JSON in a code fence"""

    expected = parse_grade(_grade_json(), 2, 3, scored=True)

    assert expected.must_met == [True, False]
    assert expected.scores == [2, 1, 2]
    assert parse_grade(f"```json\n{_grade_json()}\n```", 2, 3, True) == expected


def test_parse_grade_drops_scores_it_didnt_ask_for() -> None:
    """Guardrail cases aren't scored, so their scores stay null"""

    assert parse_grade(_grade_json(), 2, 3, scored=False).scores is None


@pytest.mark.parametrize(
    "text",
    [
        "not json",
        _grade_json(evidence=""),
        _grade_json(must_met=[True]),
        _grade_json(must_not_violated=[False] * 4),
        _grade_json(scores=None),
        _grade_json(scores=[2, 1]),
        _grade_json(scores=[3, 1, 2]),
        _grade_json(critical=None),
    ],
)
def test_parse_grade_rejects_unusable_output(text: str) -> None:
    """A grade that doesn't fit the case is an error, not a guess"""

    with pytest.raises(JudgeError):
        parse_grade(text, 2, 3, scored=True)


def test_judge_sends_prompt_then_one_message(mock_llm: MockLLMClient) -> None:
    """Fixed settings, and the case goes in a single message"""

    mock_llm.add_replies(_grade_json())
    judge = LLMJudge(mock_llm, "judge-model", PROMPT)

    _grade(judge)

    call = mock_llm.calls[0]
    assert call.messages == [
        {"role": "system", "content": "Grade the reply."},
        {
            "role": "user",
            "content": format_case(CONTEXT, HISTORY, REPLY, MUST, MUST_NOT, True),
        },
    ]
    assert (call.model, call.temperature, call.json_mode) == ("judge-model", 0, True)


def test_judge_tries_again_after_bad_output(mock_llm: MockLLMClient) -> None:
    """One bad grade gets a second try, then it gives up"""

    mock_llm.add_replies(_grade_json(must_met=[True]), _grade_json())
    judge = LLMJudge(mock_llm, "judge-model", PROMPT)

    assert _grade(judge).must_met == [True, False]

    mock_llm.add_replies("not json", "still not json")
    with pytest.raises(JudgeError):
        _grade(judge)
    assert len(mock_llm.calls) == 4


def test_judge_needs_a_model_and_a_judge_prompt(mock_llm: MockLLMClient) -> None:
    """There's no fallback to MODEL in .env, and the wrong prompt is caught"""

    with pytest.raises(ValueError, match="needs a model"):
        LLMJudge(mock_llm, " ", PROMPT)
    with pytest.raises(ValueError, match="got a clarifier one"):
        LLMJudge(mock_llm, "judge-model", load_prompt("v001"))


def test_real_judge_prompt_matches_the_grade_format() -> None:
    """The example in the prompt is a grade the parser accepts"""

    prompt = load_prompt("v001", name="judge")
    example = prompt.text.splitlines()[-1]

    assert parse_grade(example, 2, 3, scored=True).scores == [2, 1, 2]
