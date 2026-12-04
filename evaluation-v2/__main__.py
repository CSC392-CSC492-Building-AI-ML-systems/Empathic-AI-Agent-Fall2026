"""Run SAM's blinded baseline-versus-fine-tuned evaluation."""

import argparse
import asyncio
import math
import sys
from pathlib import Path

from openai import AsyncOpenAI

from evaluation.dataset_loader import DatasetError
from evaluation.llm import PROVIDER_URLS, LLMError
from evaluation.test import DEFAULT_MAX_TOKENS, EndpointError

from .agreement import agree, sample
from .cases import prepare_cases, read_prompt
from .judge_client import JudgeSettings, OpenAIJudgeClient
from .pregrade import pregrade
from .reporting import print_summary
from .runner import RESULTS, generate
from .scoring import score


def add_inputs(command: argparse.ArgumentParser) -> None:
    command.add_argument("--suite", choices=("blind", "clarification"), default="blind")
    command.add_argument(
        "--cases",
        type=Path,
        help="Override the default cases with one JSON or JSONL file",
    )
    command.add_argument("--context", choices=("app", "prompt-only"), default="app")
    command.add_argument(
        "--prompt-file", type=Path, help="Override SAM's system prompt"
    )


async def run_pregrade(args) -> int:
    settings = JudgeSettings()
    api_key = settings.judge_api_key.get_secret_value().strip()
    model = settings.judge_model.strip()
    if not api_key or not model:
        raise LLMError("Set JUDGE_API_KEY and JUDGE_MODEL in the environment or .env")

    async with AsyncOpenAI(
        api_key=api_key, base_url=PROVIDER_URLS["openai"], timeout=60.0
    ) as client:
        return await pregrade(
            args.run,
            OpenAIJudgeClient(client),
            model,
            judge_prompt=args.judge_prompt,
            labeller_prompt=args.labeller_prompt,
            parallel=args.parallel,
            output=args.output,
        )


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    commands = parser.add_subparsers(dest="command", required=True)
    validation = commands.add_parser(
        "validate", help="Check case inputs without model calls"
    )
    add_inputs(validation)

    generation = commands.add_parser(
        "generate", help="Generate paired replies and a blind scorecard"
    )
    add_inputs(generation)
    generation.add_argument("--run", type=Path, required=True)
    generation.add_argument(
        "--parallel",
        type=int,
        default=1,
        help="Concurrent requests per Hugging Face endpoint",
    )
    generation.add_argument("--temperature", type=float, default=0.0)
    generation.add_argument("--max-tokens", type=int, default=DEFAULT_MAX_TOKENS)
    generation.add_argument(
        "--order-seed", type=int, help="Optional private A/B shuffle seed"
    )
    generation.add_argument(
        "--min-delta",
        type=float,
        default=0.5,
        help="Minimum mean empathy gain out of 6",
    )
    generation.add_argument(
        "--base-revision", help="Record the base checkpoint ID and revision"
    )
    generation.add_argument("--adapter", help="Record the adapter ID and revision")
    generation.add_argument(
        "--manifest", type=Path, help="Archive a training manifest JSON file"
    )

    pregrading = commands.add_parser(
        "pregrade", help="Fill in a blind scorecard with an LLM judge"
    )
    pregrading.add_argument("--run", type=Path, required=True)
    pregrading.add_argument("--judge-prompt", default="v001")
    pregrading.add_argument("--labeller-prompt", default="v001")
    pregrading.add_argument("--parallel", type=int, default=4)
    pregrading.add_argument(
        "--output", type=Path, help="Where to save grades, sam-graded.json by default"
    )

    sampling = commands.add_parser(
        "sample", help="Copy blank rows from a blind scorecard for hand grading"
    )
    sampling.add_argument("--run", type=Path, required=True)
    sampling.add_argument("--size", type=int, default=15, help="Rows to copy")
    sampling.add_argument("--seed", type=int, default=0)
    sampling.add_argument(
        "--output", type=Path, help="Where to save them, sam-human.json by default"
    )

    agreeing = commands.add_parser(
        "agree", help="Compare hand grades with the pregrades"
    )
    agreeing.add_argument("--run", type=Path, required=True)
    agreeing.add_argument(
        "--human", type=Path, help="Hand grades, sam-human.json by default"
    )

    scoring = commands.add_parser(
        "score", help="Validate grades and summarize decoded pairs"
    )
    scoring.add_argument("--run", type=Path, required=True)
    scoring.add_argument(
        "--graded", type=Path, help="Override the run's sam-graded.json"
    )

    summary = commands.add_parser(
        "summary", help="Compare the models using saved evaluation results"
    )
    source = summary.add_mutually_exclusive_group(required=True)
    source.add_argument(
        "--run", type=Path, help="Run folder containing sam-results.json"
    )
    source.add_argument(
        "--results", type=Path, help="Path to a saved results JSON file"
    )

    args = parser.parse_args()
    try:
        if args.command == "validate":
            sources, cases = prepare_cases(
                args.suite, args.cases, args.context, read_prompt(args.prompt_file)
            )
            print(
                f"{len(cases)} valid cases in {', '.join(path.name for path in sources)}"
            )
            return 0
        if args.command == "generate":
            if args.parallel < 1:
                parser.error("parallel must be positive")
            if (
                not math.isfinite(args.temperature)
                or args.temperature < 0
                or args.max_tokens < 1
            ):
                parser.error(
                    "temperature must be finite and nonnegative and max-tokens must be positive"
                )
            if not 0 <= args.min_delta <= 6:
                parser.error("min-delta must be between 0 and 6")
            return asyncio.run(generate(args))
        if args.command == "pregrade":
            if args.parallel < 1:
                parser.error("parallel must be positive")
            return asyncio.run(run_pregrade(args))
        if args.command == "sample":
            if args.size < 1:
                parser.error("size must be positive")
            return sample(args.run, args.size, args.seed, args.output)
        if args.command == "agree":
            return agree(args.run, args.human)
        if args.command == "summary":
            return print_summary(args.results or args.run / RESULTS)
        return score(args.run, args.graded)
    except (
        OSError,
        ValueError,
        TypeError,
        KeyError,
        EndpointError,
        DatasetError,
        LLMError,
    ) as error:
        print(f"Error: {error}", file=sys.stderr)
        return 1
    except KeyboardInterrupt:
        print(
            "Stopped. Run the same generate command to resume before sharing a scorecard.",
            file=sys.stderr,
        )
        return 130


if __name__ == "__main__":
    sys.exit(main())
