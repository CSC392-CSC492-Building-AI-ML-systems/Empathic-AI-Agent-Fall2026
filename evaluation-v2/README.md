
```sh
uv run python -m evaluation-v2 validate
uv run python -m evaluation-v2 generate --run evaluation-v2/runs/blind
```

```sh
uv run python -m evaluation-v2 generate --suite clarification --run evaluation-v2/runs/clarification
uv run python -m evaluation-v2 score --run evaluation-v2/runs/clarification
```
