import asyncio
import time
from dataclasses import dataclass
from pathlib import Path

import requests
from pydantic_settings import BaseSettings, SettingsConfigDict

FINE_TUNED_ENDPOINT = "https://6ae1805fab20e518b003b166.endpoints.huggingface.cloud"
ORIGINAL_ENDPOINT = "https://6af12d1962710132ca8528e8.endpoints.huggingface.cloud"
DEFAULT_MAX_TOKENS = 1000

Messages = list[dict[str, str]]


class EndpointError(RuntimeError):
    def __init__(self, message: str, *, finish_reason: str | None = None) -> None:
        super().__init__(message)
        self.finish_reason = finish_reason


@dataclass(frozen=True)
class Completion:
    text: str
    model: str
    finish_reason: str | None
    latency_s: float
    input_tokens: int | None
    output_tokens: int | None


class _Settings(BaseSettings):
    hf_token: str = ""

    model_config = SettingsConfigDict(
        env_file=Path(__file__).resolve().parents[1] / ".env", extra="ignore"
    )


def get_hf_token() -> str:
    token = _Settings().hf_token.strip()
    if not token:
        raise EndpointError(
            "Set HF_TOKEN in the environment or the repository .env file."
        )
    return token


async def _request(
    method: str,
    url: str,
    token: str,
    payload: dict | None = None,
    *,
    retries: int = 0,
) -> tuple[dict, float]:
    headers = {"Content-Type": "application/json", "Authorization": f"Bearer {token}"}

    for attempt in range(retries + 1):
        start = time.perf_counter()
        try:
            response = await asyncio.to_thread(
                requests.request,
                method,
                url,
                headers=headers,
                json=payload,
                timeout=(10, 120),
            )
        except requests.RequestException as error:
            if attempt == retries or not isinstance(
                error, (requests.ConnectionError, requests.Timeout)
            ):
                raise EndpointError(str(error)) from error
        else:
            status = response.status_code
            transient = status in (408, 409, 429) or status >= 500
            if not transient or attempt == retries:
                break
        await asyncio.sleep(2**attempt)

    elapsed = time.perf_counter() - start
    if status in (401, 403):
        raise EndpointError("Access denied. Check your Hugging Face token.")
    if status == 503:
        raise EndpointError(
            "Endpoint unavailable. Resume it if paused, then wait for Running."
        )
    try:
        response.raise_for_status()
        data = response.json()
    except (requests.RequestException, ValueError) as error:
        raise EndpointError(str(error)) from error
    if not isinstance(data, dict):
        raise EndpointError("The endpoint returned an unexpected response.")
    return data, elapsed


async def discover_model_id(base_url: str, token: str, *, retries: int = 0) -> str:
    data, _ = await _request("GET", f"{base_url}/models", token, retries=retries)
    models = data.get("data")
    first = models[0] if isinstance(models, list) and models else None
    model = first.get("id") if isinstance(first, dict) else None
    if not isinstance(model, str) or not model.strip():
        raise EndpointError("The endpoint has not reported a loaded model.")
    return model


async def request_completion(
    base_url: str,
    model: str,
    messages: Messages,
    token: str,
    *,
    max_tokens: int = DEFAULT_MAX_TOKENS,
    temperature: float = 0.0,
    retries: int = 0,
) -> Completion:
    data, latency = await _request(
        "POST",
        f"{base_url}/chat/completions",
        token,
        {
            "model": model,
            "messages": messages,
            "max_tokens": max_tokens,
            "temperature": temperature,
            "stream": False,
        },
        retries=retries,
    )

    choices = data.get("choices")
    first = choices[0] if isinstance(choices, list) and choices else None
    choice = first if isinstance(first, dict) else {}
    reason = choice.get("finish_reason")
    finish_reason = reason if isinstance(reason, str) else None
    message = choice.get("message")
    answer = message.get("content") if isinstance(message, dict) else None
    if not isinstance(answer, str) or not answer.strip():
        raise EndpointError("The model returned no text.", finish_reason=finish_reason)
    usage = data.get("usage")
    counts = usage if isinstance(usage, dict) else {}
    return Completion(
        text=answer,
        model=data.get("model") or model,
        finish_reason=finish_reason,
        latency_s=latency,
        input_tokens=counts.get("prompt_tokens"),
        output_tokens=counts.get("completion_tokens"),
    )


async def _prompt(endpoint: str, prompt: str | Messages) -> str:
    token = get_hf_token()
    base_url = f"{endpoint}/v1"
    model = await discover_model_id(base_url, token)
    messages = (
        [{"role": "user", "content": prompt}] if isinstance(prompt, str) else prompt
    )
    return (await request_completion(base_url, model, messages, token)).text


async def prompt_fine_tune(prompt: str | Messages) -> str:
    """Return the fine-tuned model's reply to a prompt or chat history."""
    return await _prompt(FINE_TUNED_ENDPOINT, prompt)


async def prompt_original(prompt: str | Messages) -> str:
    """Return the original model's reply to a prompt or chat history."""
    return await _prompt(ORIGINAL_ENDPOINT, prompt)


if __name__ == "__main__":
    temp = asyncio.run(prompt_original("say test0"))
    temp2 = asyncio.run(prompt_fine_tune("say test1"))
    print(temp)
    print(temp2)
