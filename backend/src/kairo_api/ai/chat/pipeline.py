from collections.abc import Iterator

from kairo_api.ai.chat.context import build_chat_messages
from kairo_api.ai.providers.base import (
    ChatProvider,
    GeneratedMessage,
    StreamChunk,
    ToolExecutor,
)
from kairo_api.ai.retrieval.pgvector_retriever import (
    PgVectorRetriever,
    RetrievedContext,
)
from kairo_api.ai.search.base import SearchMode
from kairo_api.ai.search.service import SearchService
from kairo_api.ai.tools.registry import WorkspaceToolSpec


class ChatPipeline:
    """Orchestrates retrieval, prompt assembly, and LLM generation/streaming."""

    def __init__(
        self,
        *,
        provider: ChatProvider,
        retriever: PgVectorRetriever | None = None,
    ):
        self.provider = provider
        self.retriever = retriever

    def prepare(
        self,
        *,
        query: str,
        history: list[dict[str, str]],
        tools: list[WorkspaceToolSpec] | None = None,
        historical_summary: str | None = None,
        max_context_chars: int | None = None,
    ) -> tuple[list[dict[str, str]], RetrievedContext]:
        retrieved = (
            self.retriever.retrieve(query=query, history=history)
            if self.retriever is not None
            else RetrievedContext()
        )
        messages = build_chat_messages(
            history=history,
            retrieved=retrieved,
            tools=tools,
            historical_summary=historical_summary,
            max_context_chars=max_context_chars,
        )
        return messages, retrieved

    def run(
        self,
        *,
        model: str,
        query: str,
        history: list[dict[str, str]],
        tools: list[WorkspaceToolSpec] | None = None,
        tool_executor: ToolExecutor | None = None,
        search_mode: SearchMode = "automatic",
        force_web_search: bool = False,
        fallback_enabled: bool = True,
        search_service: SearchService | None = None,
        historical_summary: str | None = None,
        max_context_chars: int | None = None,
    ) -> tuple[GeneratedMessage, RetrievedContext]:
        messages, retrieved = self.prepare(
            query=query,
            history=history,
            tools=tools,
            historical_summary=historical_summary,
            max_context_chars=max_context_chars,
        )
        generated = self.provider.generate(
            model=model,
            messages=messages,
            tools=tools,
            tool_executor=tool_executor,
            search_mode=search_mode,
            force_web_search=force_web_search,
            fallback_enabled=fallback_enabled,
            search_service=search_service,
        )
        return generated, retrieved

    def stream(
        self,
        *,
        model: str,
        query: str,
        history: list[dict[str, str]],
        tools: list[WorkspaceToolSpec] | None = None,
        tool_executor: ToolExecutor | None = None,
        search_mode: SearchMode = "automatic",
        force_web_search: bool = False,
        fallback_enabled: bool = True,
        search_service: SearchService | None = None,
        historical_summary: str | None = None,
        max_context_chars: int | None = None,
    ) -> tuple[Iterator[StreamChunk], RetrievedContext]:
        messages, retrieved = self.prepare(
            query=query,
            history=history,
            tools=tools,
            historical_summary=historical_summary,
            max_context_chars=max_context_chars,
        )
        return (
            self.provider.stream(
                model=model,
                messages=messages,
                tools=tools,
                tool_executor=tool_executor,
                search_mode=search_mode,
                force_web_search=force_web_search,
                fallback_enabled=fallback_enabled,
                search_service=search_service,
            ),
            retrieved,
        )
