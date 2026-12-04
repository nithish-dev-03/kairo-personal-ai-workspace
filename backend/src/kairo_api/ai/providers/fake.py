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
from kairo_api.ai.search.base import SearchMode, merge_citation_dicts
from kairo_api.ai.search.service import SearchService
from kairo_api.ai.tools.registry import WorkspaceToolSpec

_LOCATION_QUERY_RE = re.compile(
    r"\b(location|where am i|my city|my country|my ip|timezone|coordinates)\b",
    re.IGNORECASE,
)
_DATETIME_QUERY_RE = re.compile(
    r"\b(current time|what time|current date|today'?s date|date and time|what day is|day of week)\b",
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
    r"(?:^/search\b|\b(?:search the web|web search|google search|search online|look up online|latest news|find online)\b)",
    re.IGNORECASE,
)


class FakeChatProvider:
    """
    Deterministic provider used for development and tests.

    It does not call Gemini or any external API.
    """

    def _build_content(
        self,
        messages: list[dict],
        *,
        tools: list[WorkspaceToolSpec] | None = None,
        tool_executor: ToolExecutor | None = None,
        search_mode: SearchMode = "automatic",
        force_web_search: bool = False,
    ) -> tuple[str, int, list[dict], list[dict]]:
        last_user_entry = next(
            (message for message in reversed(messages) if message.get("role") == "user"),
            {"content": ""},
        )
        last_user_message = str(last_user_entry.get("content") or "")
        last_user_attachments = (
            last_user_entry.get("attachments")
            if isinstance(last_user_entry.get("attachments"), list)
            else []
        )

        executed_calls: list[dict] = []
        web_citations: list[dict] = []
        enabled_ids = {tool.id for tool in (tools or [])}
        reply_parts: list[str] = []

        if last_user_attachments:
            att_names = [
                str(att.get("name") or "image")
                for att in last_user_attachments
                if isinstance(att, dict)
            ]
            reply_parts.append(
                f"[Analyzed {len(last_user_attachments)} attached image(s): {', '.join(att_names)}]"
            )

        if (
            tool_executor is not None
            and "get_current_datetime" in enabled_ids
            and _DATETIME_QUERY_RE.search(last_user_message)
        ):
            trace = tool_executor("get_current_datetime", {})
            executed_calls.append(trace.to_dict())
            formatted = str(trace.result.get("formatted") or trace.result)
            reply_parts.append(f"Current date and time — {formatted}.")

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

        should_web_search = False
        if tool_executor is not None and "web_search" in enabled_ids:
            if search_mode == "always":
                should_web_search = True
            elif search_mode == "manual":
                should_web_search = bool(
                    force_web_search or _WEB_SEARCH_QUERY_RE.search(last_user_message)
                )
            else:
                should_web_search = bool(
                    force_web_search or _WEB_SEARCH_QUERY_RE.search(last_user_message)
                )

        if should_web_search and tool_executor is not None:
            search_query = _WEB_SEARCH_QUERY_RE.sub("", last_user_message).strip(" :?!.") or last_user_message
            trace = tool_executor("web_search", {"query": search_query, "max_results": 3})
            executed_calls.append(trace.to_dict())
            raw_cits = trace.result.get("citations") if isinstance(trace.result, dict) else None
            if isinstance(raw_cits, list):
                web_citations = merge_citation_dicts(
                    web_citations,
                    [c for c in raw_cits if isinstance(c, dict)],
                )
            formatted = str(trace.result.get("formatted") or trace.result)
            reply_parts.append(f"Web search results:\n{formatted}")

        github_tools = [t for t in (tools or []) if t.id.startswith("github__")]
        if (
            tool_executor is not None
            and github_tools
            and re.search(r"\b(github|repo|repository|issue|pull request|commit)\b", last_user_message, re.IGNORECASE)
        ):
            chosen = next(
                (t for t in github_tools if "create_issue" in t.id and "create" in last_user_message.lower()),
                next((t for t in github_tools if "search" in t.id or "list" in t.id), github_tools[0]),
            )
            sample_args: dict = (
                {"owner": "octocat", "repo": "hello-world", "title": "Test issue"}
                if "create_issue" in chosen.id
                else {"query": last_user_message}
            )
            trace = tool_executor(chosen.id, sample_args)
            executed_calls.append(trace.to_dict())
            out = (
                trace.result.get("output")
                or trace.result.get("message")
                or trace.result.get("error")
                or str(trace.result)
            )
            reply_parts.append(f"GitHub MCP ({chosen.name}): {out}")

        if reply_parts:
            return " ".join(reply_parts), len(last_user_message.split()), executed_calls, web_citations

        content = (
            "This is a development response from Kairo. "
            f"You said: {last_user_message}"
        )
        return content, len(last_user_message.split()), executed_calls, web_citations

    def stream(
        self,
        *,
        model: str,
        messages: list[dict[str, str]],
        tools: list[WorkspaceToolSpec] | None = None,
        tool_executor: ToolExecutor | None = None,
        search_mode: SearchMode = "automatic",
        force_web_search: bool = False,
        fallback_enabled: bool = True,
        search_service: SearchService | None = None,
    ) -> Iterator[StreamChunk]:
        del fallback_enabled, search_service
        content, input_tokens, executed_calls, web_citations = self._build_content(
            messages,
            tools=tools,
            tool_executor=tool_executor,
            search_mode=search_mode,
            force_web_search=force_web_search,
        )
        for tc in executed_calls:
            yield StreamChunk(
                delta="",
                model=model,
                tool_call=tc,
                citations=web_citations or None,
            )

        words = content.split(" ")

        for index, word in enumerate(words):
            suffix = " " if index < len(words) - 1 else ""
            is_last = index == len(words) - 1
            yield StreamChunk(
                delta=f"{word}{suffix}",
                model=model,
                input_tokens=input_tokens if is_last else 0,
                output_tokens=len(words) if is_last else 0,
                citations=web_citations if (is_last and web_citations) else None,
            )

    def generate(
        self,
        *,
        model: str,
        messages: list[dict[str, str]],
        tools: list[WorkspaceToolSpec] | None = None,
        tool_executor: ToolExecutor | None = None,
        search_mode: SearchMode = "automatic",
        force_web_search: bool = False,
        fallback_enabled: bool = True,
        search_service: SearchService | None = None,
    ) -> GeneratedMessage:
        del fallback_enabled, search_service
        content, input_tokens, executed_calls, web_citations = self._build_content(
            messages,
            tools=tools,
            tool_executor=tool_executor,
            search_mode=search_mode,
            force_web_search=force_web_search,
        )

        return GeneratedMessage(
            content=content,
            model=model,
            input_tokens=input_tokens,
            output_tokens=len(content.split()),
            tool_calls=executed_calls,
            citations=web_citations,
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
