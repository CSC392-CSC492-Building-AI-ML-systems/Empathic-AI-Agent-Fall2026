"""OpenAI access for rubric grading and clarification labelling."""

from time import perf_counter
from typing import cast

from openai import AsyncOpenAI, BadRequestError, OpenAIError, omit
from openai.types.chat import ChatCompletion, ChatCompletionMessageParam
from pydantic import SecretStr
from pydantic_settings import BaseSettings, SettingsConfigDict

from evaluation.llm import LLMError, LLMResponse, Messages


class JudgeSettings(BaseSettings):
    judge_api_key: SecretStr = SecretStr("")
    judge_model: str = ""

    model_config = SettingsConfigDict(env_file=".env", extra="ignore")


class OpenAIJudgeClient:
    def __init__(self, client: AsyncOpenAI) -> None:
        self.client = client
        self._models_without_temperature: set[str] = set()

    async def complete(
        self,
        messages: Messages,
        *,
        model: str | None = None,
        temperature: float = 0.0,
        max_tokens: int = 1024,
        json_mode: bool = False,
    ) -> LLMResponse:
        if not model:
            raise LLMError("JUDGE_MODEL is required for OpenAI grading")

        async def request(send_temperature: bool) -> ChatCompletion:
            return await self.client.chat.completions.create(
                model=model,
                messages=cast(list[ChatCompletionMessageParam], messages),
                response_format={"type": "json_object"} if json_mode else omit,
                reasoning_effort="none" if model.startswith("gpt-6-luna") else omit,
                temperature=temperature if send_temperature else omit,
                max_completion_tokens=max_tokens,
            )

        started = perf_counter()
        send_temperature = model not in self._models_without_temperature
        try:
            try:
                response = await request(send_temperature)
            except BadRequestError as error:
                unsupported_temperature = (
                    error.param == "temperature"
                    and error.code in {"unsupported_value", "unsupported_parameter"}
                ) or (
                    "'temperature' does not support" in error.message
                    and "Only the default" in error.message
                )
                if not send_temperature or not unsupported_temperature:
                    raise
                self._models_without_temperature.add(model)
                response = await request(False)
        except OpenAIError as error:
            raise LLMError(f"OpenAI grading request failed: {error}") from error

        choice = response.choices[0] if response.choices else None
        text = choice.message.content if choice else None
        if not text or not text.strip():
            reason = choice.finish_reason if choice else "no choice"
            raise LLMError(f"The OpenAI judge returned no text ({reason})")

        usage = response.usage
        return LLMResponse(
            text=text,
            model=response.model or model,
            input_tokens=usage.prompt_tokens if usage else None,
            output_tokens=usage.completion_tokens if usage else None,
            latency_s=perf_counter() - started,
        )
