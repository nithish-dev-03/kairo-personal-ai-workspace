from collections.abc import Iterator

from kairo_api.ai.chat.context import build_chat_messages
from kairo_api.ai.providers.base import ChatProvider, GeneratedMessage, StreamChunk
from kairo_api.ai.retrieval.pgvector_retriever import (
    PgVectorRetriever,
    RetrievedContext,
)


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
    ) -> tuple[list[dict[str, str]], RetrievedContext]:
        retrieved = (
            self.retriever.retrieve(query=query, history=history)
            if self.retriever is not None
            else RetrievedContext()
        )
        messages = build_chat_messages(history=history, retrieved=retrieved)
        return messages, retrieved

    def run(
        self,
        *,
        model: str,
        query: str,
        history: list[dict[str, str]],
    ) -> tuple[GeneratedMessage, RetrievedContext]:
        messages, retrieved = self.prepare(query=query, history=history)
        generated = self.provider.generate(model=model, messages=messages)
        return generated, retrieved

    def stream(
        self,
        *,
        model: str,
        query: str,
        history: list[dict[str, str]],
    ) -> tuple[Iterator[StreamChunk], RetrievedContext]:
        messages, retrieved = self.prepare(query=query, history=history)
        return self.provider.stream(model=model, messages=messages), retrieved
