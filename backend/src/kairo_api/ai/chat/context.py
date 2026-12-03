from typing import Any

from kairo_api.ai.chat.prompts import build_system_prompt
from kairo_api.ai.retrieval.pgvector_retriever import RetrievedContext
from kairo_api.ai.tools.registry import WorkspaceToolSpec

MAX_HISTORY_MESSAGES = 20
MAX_CONTEXT_CHARS = 24_000


def build_chat_messages(
    *,
    history: list[dict[str, Any]],
    retrieved: RetrievedContext,
    tools: list[WorkspaceToolSpec] | None = None,
) -> list[dict[str, Any]]:
    """Assemble bounded conversation history with a grounded system prompt."""
    system_prompt = build_system_prompt(retrieved, tools=tools)
    bounded: list[dict[str, Any]] = []
    remaining_chars = max(2_000, MAX_CONTEXT_CHARS - len(system_prompt))

    for message in reversed(history[-MAX_HISTORY_MESSAGES:]):
        content = str(message.get("content", ""))
        if len(content) > remaining_chars and bounded:
            break
        entry: dict[str, Any] = {
            "role": message["role"],
            "content": content[:remaining_chars],
        }
        if message.get("attachments"):
            entry["attachments"] = list(message["attachments"])
        bounded.append(entry)
        remaining_chars -= len(content[:remaining_chars])
        if remaining_chars <= 0:
            break

    bounded.reverse()
    return [{"role": "system", "content": system_prompt}, *bounded]
