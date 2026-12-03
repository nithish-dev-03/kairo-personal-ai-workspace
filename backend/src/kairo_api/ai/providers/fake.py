import io
import re
import wave
from collections.abc import Iterator

from kairo_api.ai.providers.base import (
    ChatProvider,
    GeneratedMessage,
    StreamChunk,
    ToolExecutor,
)
from kairo_api.ai.tools.registry import WorkspaceToolSpec

_LOCATION_QUERY_RE = re.compile(
    r"\b(location|where am i|my city|my country|my ip|timezone|coordinates)\b",
    re.IGNORECASE,
)
_WEATHER_QUERY_RE = re.compile(
    r"\b(weather|temperature|forecast|rain|sunny|humidity|wind)\b",
    re.IGNORECASE,
)
_CITY_IN_QUERY_RE = re.compile(
    r"\b(?:in|for)\s+([A-Z][a-zA-Z\s]{1,32}?)(?:[?.!,]|$)",
)
_WEB_SEARCH_QUERY_RE = re.compile(
    r"\b(search the web|web search|search online|look up online|latest news|find online)\b",
    re.IGNORECASE,
)


class FakeChatProvider:
    """
    Deterministic provider used for development and tests.

    It does not call Gemini or any external API.
    """

    def _build_content(
        self,
        messages: list[dict[str, str]],
        *,
        tools: list[WorkspaceToolSpec] | None = None,
        tool_executor: ToolExecutor | None = None,
    ) -> tuple[str, int, list[dict]]:
        last_user_message = next(
            (
                message["content"]
                for message in reversed(messages)
                if message.get("role") == "user"
            ),
            "",
        )

        executed_calls: list[dict] = []
        enabled_ids = {tool.id for tool in (tools or [])}
        reply_parts: list[str] = []

        if (
            tool_executor is not None
            and "get_current_location" in enabled_ids
            and _LOCATION_QUERY_RE.search(last_user_message)
        ):
            trace = tool_executor("get_current_location", {"include_coordinates": True})
            executed_calls.append(trace.to_dict())
            formatted = str(trace.result.get("formatted") or trace.result)
            reply_parts.append(f"Your current location is {formatted}.")

        if (
            tool_executor is not None
            and "get_current_weather" in enabled_ids
            and _WEATHER_QUERY_RE.search(last_user_message)
        ):
            city_match = _CITY_IN_QUERY_RE.search(last_user_message)
            weather_args: dict = {"unit": "fahrenheit" if "fahrenheit" in last_user_message.lower() else "celsius"}
            if city_match:
                weather_args["location"] = city_match.group(1).strip()
            trace = tool_executor("get_current_weather", weather_args)
            executed_calls.append(trace.to_dict())
            formatted = str(trace.result.get("formatted") or trace.result)
            reply_parts.append(f"Current weather — {formatted}.")

        if (
            tool_executor is not None
            and "web_search" in enabled_ids
            and _WEB_SEARCH_QUERY_RE.search(last_user_message)
        ):
            search_query = _WEB_SEARCH_QUERY_RE.sub("", last_user_message).strip(" :?!.") or last_user_message
            trace = tool_executor("web_search", {"query": search_query, "max_results": 3})
            executed_calls.append(trace.to_dict())
            formatted = str(trace.result.get("formatted") or trace.result)
            reply_parts.append(f"Web search results:\n{formatted}")

        if reply_parts:
            return " ".join(reply_parts), len(last_user_message.split()), executed_calls

        content = (
            "This is a development response from Kairo. "
            f"You said: {last_user_message}"
        )
        return content, len(last_user_message.split()), executed_calls

    def stream(
        self,
        *,
        model: str,
        messages: list[dict[str, str]],
        tools: list[WorkspaceToolSpec] | None = None,
        tool_executor: ToolExecutor | None = None,
    ) -> Iterator[StreamChunk]:
        content, input_tokens, executed_calls = self._build_content(
            messages,
            tools=tools,
            tool_executor=tool_executor,
        )
        for tc in executed_calls:
            yield StreamChunk(delta="", model=model, tool_call=tc)

        words = content.split(" ")

        for index, word in enumerate(words):
            suffix = " " if index < len(words) - 1 else ""
            is_last = index == len(words) - 1
            yield StreamChunk(
                delta=f"{word}{suffix}",
                model=model,
                input_tokens=input_tokens if is_last else 0,
                output_tokens=len(words) if is_last else 0,
            )

    def generate(
        self,
        *,
        model: str,
        messages: list[dict[str, str]],
        tools: list[WorkspaceToolSpec] | None = None,
        tool_executor: ToolExecutor | None = None,
    ) -> GeneratedMessage:
        content, input_tokens, executed_calls = self._build_content(
            messages,
            tools=tools,
            tool_executor=tool_executor,
        )

        return GeneratedMessage(
            content=content,
            model=model,
            input_tokens=input_tokens,
            output_tokens=len(content.split()),
            tool_calls=executed_calls,
        )

    def transcribe_audio(
        self,
        *,
        audio_bytes: bytes,
        mime_type: str,
        model: str,
        language: str = "en-US",
    ) -> str:
        if not audio_bytes:
            return ""
        return f"Simulated voice transcript ({len(audio_bytes)} bytes, {mime_type}, {language})."

    def synthesize_speech(
        self,
        *,
        text: str,
        model: str,
        voice: str = "Kore",
    ) -> tuple[bytes, str]:
        del text, model, voice
        buf = io.BytesIO()
        with wave.open(buf, "wb") as wav:
            wav.setnchannels(1)
            wav.setsampwidth(2)
            wav.setframerate(24000)
            wav.writeframes(b"\x00\x00" * 1200)
        return buf.getvalue(), "audio/wav"


def create_fake_provider() -> ChatProvider:
    return FakeChatProvider()
