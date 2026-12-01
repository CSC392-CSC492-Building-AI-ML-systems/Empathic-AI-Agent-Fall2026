# Sam benchmark runners

Use the same runner for every model version. Supply the model ID and chat-completions URL for each deployment. For a comparison between checkpoints, use the same case set and prompt. For a prompt comparison, use two distinct run labels for the same model ID.

| Benchmark | Included cases | Metric |
| --- | --- | --- |
| EQ-Bench 4 | `cases/eqbench_pilot10.json` and `cases/eqbench_heldout30.json` preserve the two project splits and their judge assignments. | Scenario wins, ties, and losses, an exact 95% interval for wins among decisive cases, and the two-model Elo gap with a scenario bootstrap interval. The `elo` command calculates the shared Elo ladder from the comparison files you supply. |
| MentalHealthBench | `cases/mentalhealthbench12.json` contains the 12 English non-acute adult histories and 53 signed rubric items used in the pilot. | Average of the case scores. Each case score is the signed points earned divided by the available positive points, with a floor of zero. |

## Setup

Use Python 3.11 or newer. Open a terminal at your project root and run `cd benchmarks`. Run the rest of the commands from this folder. If your Python command is `python3`, use it in place of `python` below.

For MentalHealthBench, install `requests`.

```sh
python -m pip install requests
```

For EQ-Bench, clone EQ-Bench 4 if the project root does not already contain an `eqbench4` checkout.

```sh
git clone https://github.com/EQ-bench/eqbench4.git ../eqbench4
```

Install the checkout in the Python environment you will use to run the benchmark.

```sh
python -m pip install -e ../eqbench4
```

These runners were tested against the project's EQ-Bench 4 checkout at commit `93dcb7f5d430433ad49d501e672a98bcff2c9678` with local API and resume fixes. [EQ-Bench 4](https://github.com/EQ-bench/eqbench4)

## API keys

Create **`benchmarks/.env`** next to `run_eqbench.py` and `run_mentalhealthbench.py`. Replace the example values with your own keys. Git ignores this file.

```dotenv
HF_TOKEN=replace_with_your_hugging_face_token
OPENROUTER_API_KEY=replace_with_your_openrouter_api_key
```

- `HF_TOKEN` needs permission to call your Hugging Face endpoint. Both runners use it for `generate`.
- `OPENROUTER_API_KEY` is used by EQ-Bench for the simulated user in `generate` and the judges in `judge`. You can omit it if you only run MentalHealthBench.

Load the keys into your terminal. The runners read environment variables from the terminal that starts them.

**Windows PowerShell**

```powershell
Get-Content -LiteralPath '.\.env' | ForEach-Object {
    if ($_ -match '^\s*(HF_TOKEN|OPENROUTER_API_KEY)\s*=\s*["'']?([^\s#"'']+)') {
        [Environment]::SetEnvironmentVariable($Matches[1], $Matches[2], 'Process')
    }
}
```

If your keys are already in the project root's `.env`, use `'..\.env'` as the file path above.

**macOS or Linux with Bash or Zsh**

```bash
set -a
. ./.env
set +a
```

Run the benchmark in the same terminal. Repeat the loading step when you open a new terminal. If you already export your endpoint token under a different variable name, pass `--key-env VARIABLE_NAME` to `generate`.

## Hugging Face endpoint

Wait until the endpoint shows **Running** before running `generate`.

- For `--api-url`, use the **Endpoint URL** from **Overview** with `/v1/chat/completions` at the end, for example `https://your-endpoint.endpoints.huggingface.cloud/v1/chat/completions`.
- For `--model`, use the exact served model ID, for example `--model "friendly-empathy-v6.2"`.

If you need to look up the model ID, replace the example host below and run this in PowerShell after loading `HF_TOKEN`.

```powershell
(Invoke-RestMethod -Uri 'https://your-endpoint.endpoints.huggingface.cloud/v1/models' -Headers @{Authorization = "Bearer $env:HF_TOKEN"}).data |
    Select-Object -ExpandProperty id
```

You can pause the endpoint once generation finishes. EQ-Bench judging uses OpenRouter. Scoring and Elo use saved files.

## EQ-Bench 4

`generate` runs one model at a time. `judge` needs conversations from a candidate and a reference because it compares them on each scenario to report wins, ties, losses, and the Elo gap. Use untuned Llama 3 as the reference to measure the effect of fine-tuning. An existing reference file works if it contains complete conversations for the same cases, persona, and turn limit.

In the examples, replace `MODEL_A` with the reference model ID, `MODEL_B` with the candidate model ID, and each example URL with that deployment's chat-completions URL. If you already have a matching reference file, use its path with `--reference` and skip the first command. If both deployments serve the same ID, give each generation a different `--label`.

```sh
python run_eqbench.py generate --model MODEL_A --api-url https://endpoint-a.example/v1/chat/completions --output runs/reference.json
python run_eqbench.py generate --model MODEL_B --api-url https://endpoint-b.example/v1/chat/completions --output runs/candidate.json
python run_eqbench.py judge --reference runs/reference.json --candidate runs/candidate.json --output runs/pairs.json
```

The commands above use the 10-case pilot. Add `--case-set heldout30` to both generation commands and the judging command to use the 30-case split. Add `--system-prompt prompt.txt` during generation to append the supplied instructions to the standard EQ-Bench scenario instructions. Each scenario contributes one result after the same assigned judge sees the two anonymized conversations in both orders.

The preference rate counts a tie as half a win. The decisive win rate uses only wins and losses. The two-model Elo gap uses EQ-Bench's fractional Bradley–Terry fit on the matched scenarios. To score saved pairs or update a shared Elo table using archived pairs, run the offline commands below.

```sh
python run_eqbench.py score runs/pairs.json
python run_eqbench.py elo path/to/archived_comparisons runs/pairs.json --output-dir runs/ladder
```

## MentalHealthBench

MentalHealthBench grades each model's replies against its rubrics, so a single model run is enough. Generate one reply for each supplied conversation history. Replace `MODEL_B` and the example URL with the served model ID and chat-completions URL for the deployment you want to test. Add `--system-prompt prompt.txt` to prepend the same app instructions used in EQ-Bench.

```sh
python run_mentalhealthbench.py generate --model MODEL_B --api-url https://endpoint-b.example/v1/chat/completions --output runs/mentalhealth.json
```

Open the generated `runs/mentalhealth-judgments.json` review file. It contains each history, reply, and clinician-written criterion. A reviewer replaces every `"met": null` with `"met": true` if the criterion applies to the reply or `"met": false` otherwise. A met negative criterion subtracts its points. Save the completed review file and run the scoring command below.

```sh
python run_mentalhealthbench.py score --answers runs/mentalhealth.json --judgments runs/mentalhealth-judgments.json --output runs/mentalhealth-score.json
```

## Resume an interrupted run

Rerun the same `generate` or EQ-Bench `judge` command with the same `--output` path. Keep the saved JSON and EQ-Bench's accompanying `.settings.json` file. Completed cases are reused. If you opened a new terminal, reload your API keys there first. For `generate`, wait for the endpoint to be **Running** on the same model revision.

If Ctrl+C leaves requests running, close that run's terminal before starting it again. If a judge reply is cut off or invalid, EQ-Bench retries that presentation order. If those retries run out, repeat `judge` to continue from the saved comparisons.

Use a fresh output path when you change the model, endpoint URL, system prompt, or case set.

## Sources

The EQ-Bench files select scenarios from the EQ-Bench 4 release. They preserve the scenario contents used by the saved pilots. [EQ-Bench 4 methodology and data](https://github.com/EQ-bench/eqbench4) · [License](licenses/EQ-Bench-4.txt)

The MentalHealthBench file selects histories and rubrics from OpenAI's published dataset. The full release checksum is stored with the selection. [OpenAI MentalHealthBench](https://openai.com/index/introducing-mentalhealthbench/) · [License](licenses/MentalHealthBench.txt)


This is readme and two benchmark testing files are generated by GPT6.2-sol with prompt "help me run the benchmark and give me the code for them"