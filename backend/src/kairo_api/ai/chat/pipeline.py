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
    ) -> tuple[list[dict[str, str]], RetrievedContext]:
        retrieved = (
            self.retriever.retrieve(query=query, history=history)
            if self.retriever is not None
            else RetrievedContext()
        )
        messages = build_chat_messages(history=history, retrieved=retrieved, tools=tools)
        return messages, retrieved

    def run(
        self,
        *,
        model: str,
        query: str,
        history: list[dict[str, str]],
        tools: list[WorkspaceToolSpec] | None = None,
        tool_executor: ToolExecutor | None = None,
    ) -> tuple[GeneratedMessage, RetrievedContext]:
        messages, retrieved = self.prepare(query=query, history=history, tools=tools)
        generated = self.provider.generate(
            model=model,
            messages=messages,
            tools=tools,
            tool_executor=tool_executor,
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
    ) -> tuple[Iterator[StreamChunk], RetrievedContext]:
        messages, retrieved = self.prepare(query=query, history=history, tools=tools)
        return (
            self.provider.stream(
                model=model,
                messages=messages,
                tools=tools,
                tool_executor=tool_executor,
            ),
            retrieved,
        )
