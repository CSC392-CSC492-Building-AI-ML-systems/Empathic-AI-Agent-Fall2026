"""Run SAM's blinded baseline-versus-fine-tuned evaluation."""

import argparse
import asyncio
import math
import sys
from pathlib import Path

from evaluation.dataset_loader import DatasetError
from evaluation.test import DEFAULT_MAX_TOKENS, EndpointError

from .cases import prepare_cases, read_prompt
from .runner import generate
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

    scoring = commands.add_parser(
        "score", help="Validate grades and summarize decoded pairs"
    )
    scoring.add_argument("--run", type=Path, required=True)
    scoring.add_argument(
        "--graded", type=Path, help="Override the run's sam-graded.json"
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
        return score(args.run, args.graded)
    except (
        OSError,
        ValueError,
        TypeError,
        KeyError,
        EndpointError,
        DatasetError,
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
