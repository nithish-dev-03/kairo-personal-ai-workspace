from collections.abc import Callable, Iterator
from dataclasses import dataclass, field
from typing import Any, Protocol

from kairo_api.ai.search.base import SearchMode
from kairo_api.ai.search.service import SearchService
from kairo_api.ai.tools.registry import ToolExecutionTrace, WorkspaceToolSpec

ToolExecutor = Callable[[str, dict[str, Any] | None], ToolExecutionTrace]


@dataclass(slots=True)
class GeneratedMessage:
    content: str
    model: str
    input_tokens: int = 0
    output_tokens: int = 0
    tool_calls: list[dict[str, Any]] = field(default_factory=list)
    citations: list[dict[str, Any]] = field(default_factory=list)


@dataclass(slots=True)
class StreamChunk:
    delta: str
    model: str
    input_tokens: int = 0
    output_tokens: int = 0
    tool_call: dict[str, Any] | None = None
    citations: list[dict[str, Any]] | None = None


class ChatProvider(Protocol):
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
        """Generate a complete assistant response."""
        ...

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
        """Stream assistant response chunks."""
        ...

    def transcribe_audio(
        self,
        *,
        audio_bytes: bytes,
        mime_type: str,
        model: str,
        language: str = "en-US",
    ) -> str:
        """Transcribe spoken audio bytes into plain text."""
        ...

    def synthesize_speech(
        self,
        *,
        text: str,
        model: str,
        voice: str = "Kore",
    ) -> tuple[bytes, str]:
        """Synthesize text into audio bytes and MIME type (e.g. audio/wav)."""
        ...
