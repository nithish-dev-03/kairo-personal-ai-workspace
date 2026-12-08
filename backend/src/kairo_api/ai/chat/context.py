from typing import Any

from kairo_api.ai.chat.context_budget import format_untrusted_summary_block
from kairo_api.ai.chat.prompts import build_system_prompt
from kairo_api.ai.retrieval.pgvector_retriever import RetrievedContext
from kairo_api.ai.tools.registry import WorkspaceToolSpec

DEFAULT_MAX_HISTORY_MESSAGES = 40
DEFAULT_MAX_CONTEXT_CHARS = 96_000


def build_chat_messages(
    *,
    history: list[dict[str, Any]],
    retrieved: RetrievedContext,
    tools: list[WorkspaceToolSpec] | None = None,
    historical_summary: str | None = None,
    max_context_chars: int | None = None,
) -> list[dict[str, Any]]:
    """Assemble reconstructed context with optional delimited historical summary + recent turns."""
    summary_block = (
        format_untrusted_summary_block(historical_summary)
        if historical_summary and historical_summary.strip()
        else None
    )
    system_prompt = build_system_prompt(
        retrieved,
        tools=tools,
        historical_summary=summary_block,
    )
    char_budget = max(4_000, max_context_chars or DEFAULT_MAX_CONTEXT_CHARS)
    bounded: list[dict[str, Any]] = []
    remaining_chars = max(2_000, char_budget - len(system_prompt))

    recent_pool = history if historical_summary else history[-DEFAULT_MAX_HISTORY_MESSAGES:]
    for message in reversed(recent_pool):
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
