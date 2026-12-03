import json
import logging
import time
from collections.abc import Callable, Iterator
from datetime import UTC, datetime
from uuid import uuid4

from sqlalchemy.orm import Session

from kairo_api.ai.chat.pipeline import ChatPipeline
from kairo_api.ai.embeddings.base import EmbeddingProvider
from kairo_api.ai.integrations.github import GitHubToolAdapter
from kairo_api.ai.providers.base import ChatProvider, ToolExecutor
from kairo_api.ai.retrieval.pgvector_retriever import PgVectorRetriever
from kairo_api.ai.search import (
    SearchMode,
    SearchProviderError,
    SearchService,
    merge_citation_dicts,
)
from kairo_api.ai.tools import (
    ToolExecutionContext,
    ToolExecutionTrace,
    WorkspaceToolSpec,
    execute_tool,
)
from kairo_api.errors import AppError
from kairo_api.models import Conversation, Message
from kairo_api.repositories import ConversationRepository, Repository
from kairo_api.schemas import (
    ChatCitation,
    ChatRequest,
    ChatResponse,
    PendingConfirmationPayload,
    RegenerateRequest,
    TokenUsage,
    ToolCallBadgeResponse,
)
from kairo_api.services.tool_service import ToolService

logger = logging.getLogger("kairo_api.chat")


class ChatService:
    def __init__(
        self,
        db: Session,
        workspace_id: str,
        user_id: str,
        provider: ChatProvider,
        embedder: EmbeddingProvider | None = None,
        model_resolver: Callable[[str], str] | None = None,
    ):
        self.db = db
        self.workspace_id = workspace_id
        self.user_id = user_id
        self.provider = provider
        self.model_resolver = model_resolver

        self.conversation_repository = Repository(
            db=db,
            model=Conversation,
            workspace_id=workspace_id,
            user_id=user_id,
        )
        self.message_repository = ConversationRepository(
            db=db,
            workspace_id=workspace_id,
            user_id=user_id,
        )
        retriever = (
            PgVectorRetriever(
                db=db,
                workspace_id=workspace_id,
                user_id=user_id,
                embedder=embedder,
            )
            if embedder is not None
            else None
        )
        self.pipeline = ChatPipeline(provider=provider, retriever=retriever)
        self.tool_service = ToolService(db=db, workspace_id=workspace_id, user_id=user_id)

    def _prepare_tools(
        self,
        *,
        requested_ids: list[str] | None,
        client_ip: str | None,
        client_timezone: str | None,
        client_location: dict | None,
        model: str,
        requested_search_mode: SearchMode | None = None,
        approved_action_tokens: list[str] | None = None,
    ) -> tuple[
        list[WorkspaceToolSpec],
        ToolExecutor,
        SearchMode,
        bool,
        SearchService,
        list[dict],
    ]:
        builtin_tools = self.tool_service.get_enabled_specs(requested_ids)
        github_adapter = GitHubToolAdapter(
            db=self.db,
            workspace_id=self.workspace_id,
            user_id=self.user_id,
        )
        github_tools, github_row_map = github_adapter.get_enabled_specs(requested_ids)
        tools = [*builtin_tools, *github_tools]

        stored_mode, fallback_enabled = self.tool_service.get_web_search_settings()
        search_mode: SearchMode = requested_search_mode or stored_mode
        search_service = self.tool_service.build_search_service(
            fallback_enabled=fallback_enabled
        )
        context = ToolExecutionContext(
            workspace_id=self.workspace_id,
            user_id=self.user_id,
            client_ip=client_ip,
            client_timezone=client_timezone,
            client_location=client_location,
        )

        executed_web_queries: dict[str, ToolExecutionTrace] = {}
        pending_confirmations: list[dict] = []

        def executor(tool_id: str, args: dict | None = None) -> ToolExecutionTrace:
            if tool_id in github_row_map or tool_id.startswith("github__"):
                return github_adapter.execute_mcp_tool(
                    declared_tool_id=tool_id,
                    tool_row=github_row_map.get(tool_id),
                    context=context,
                    args=args,
                    approved_tokens=approved_action_tokens,
                    pending_confirmations=pending_confirmations,
                )

            if tool_id == "web_search":
                parsed = dict(args or {})
                query = str(parsed.get("query") or "").strip()
                norm_key = query.lower()
                if norm_key and norm_key in executed_web_queries:
                    return executed_web_queries[norm_key]
                try:
                    max_results = int(parsed.get("max_results", 5))
                except (TypeError, ValueError):
                    max_results = 5
                region = str(parsed.get("region") or "wt-wt")

                started = time.perf_counter()
                try:
                    resp = search_service.search(
                        query=query,
                        model=model,
                        max_results=max_results,
                        region=region,
                        context=context,
                    )
                    duration_ms = max(1, round((time.perf_counter() - started) * 1000))
                    trace = ToolExecutionTrace(
                        id=f"tc-{uuid4().hex[:8]}",
                        tool_name="web_search",
                        arguments_summary=f'query="{query[:80]}"',
                        duration_ms=duration_ms,
                        result=resp.to_tool_payload(query),
                    )
                except SearchProviderError as exc:
                    duration_ms = max(1, round((time.perf_counter() - started) * 1000))
                    trace = ToolExecutionTrace(
                        id=f"tc-{uuid4().hex[:8]}",
                        tool_name="web_search",
                        arguments_summary=f'query="{query[:80]}"',
                        duration_ms=duration_ms,
                        result={
                            "error": exc.message,
                            "code": exc.code,
                            "results": [],
                            "citations": [],
                        },
                    )
                if norm_key:
                    executed_web_queries[norm_key] = trace
                return trace

            return execute_tool(tool_id, context, args)

        return tools, executor, search_mode, fallback_enabled, search_service, pending_confirmations

    def _resolve_model(self, conversation: Conversation, requested: str) -> str:
        chosen = requested or conversation.model
        return self.model_resolver(chosen) if self.model_resolver else chosen

    @staticmethod
    def _history_entries(messages: list[Message]) -> list[dict]:
        entries: list[dict] = []
        for message in messages:
            item: dict = {"role": message.role, "content": message.content}
            if message.attachments:
                item["attachments"] = list(message.attachments)
            entries.append(item)
        return entries

    def _prepare_turn(
        self,
        payload: ChatRequest,
    ) -> tuple[Conversation, list[dict], str]:
        conversation = self.conversation_repository.get_or_forbid(
            payload.conversation_id,
            resource_name="Conversation",
        )
        model = self._resolve_model(conversation, payload.model)
        attachments_dicts = [att.model_dump() for att in payload.attachments]

        self.message_repository.add_message(
            conversation_id=conversation.id,
            role="user",
            content=payload.message,
            attachments=attachments_dicts,
        )

        stored_messages = list(
            self.message_repository.list_messages(conversation_id=conversation.id)
        )
        history = self._history_entries(stored_messages)

        return conversation, history, model

    def _prepare_regenerate(
        self,
        payload: RegenerateRequest,
    ) -> tuple[Conversation, list[dict], str, str, list[Message]]:
        conversation = self.conversation_repository.get_or_forbid(
            payload.conversation_id,
            resource_name="Conversation",
        )
        model = self._resolve_model(conversation, payload.model)

        stored_messages = list(
            self.message_repository.list_messages(conversation_id=conversation.id)
        )
        if payload.user_message_id:
            target_idx = next(
                (
                    idx
                    for idx, msg in enumerate(stored_messages)
                    if msg.id == payload.user_message_id
                ),
                -1,
            )
            if target_idx == -1:
                raise AppError(
                    code="MESSAGE_NOT_FOUND",
                    message="Target user message not found",
                    status_code=404,
                )
            if stored_messages[target_idx].role != "user":
                raise AppError(
                    code="INVALID_REGENERATE_TARGET",
                    message="Can only regenerate from a user message",
                    status_code=400,
                )
            target_user = stored_messages[target_idx]
            history = self._history_entries(stored_messages[: target_idx + 1])
            trailing = list(stored_messages[target_idx + 1 :])
            return conversation, history, target_user.content, model, trailing

        last_user_idx = -1
        for idx in range(len(stored_messages) - 1, -1, -1):
            if stored_messages[idx].role == "user":
                last_user_idx = idx
                break

        if last_user_idx == -1:
            raise AppError(
                code="NO_USER_MESSAGE",
                message="Cannot regenerate without an existing user message",
                status_code=400,
            )

        last_user = stored_messages[last_user_idx]
        history = self._history_entries(stored_messages[: last_user_idx + 1])
        trailing = [
            msg for msg in stored_messages[last_user_idx + 1 :] if msg.role == "assistant"
        ]
        return conversation, history, last_user.content, model, trailing

    def _persist_assistant_turn(
        self,
        *,
        conversation: Conversation,
        model: str,
        content: str,
        input_tokens: int,
        output_tokens: int,
        citations_dicts: list[dict],
        tool_calls_dicts: list[dict] | None = None,
        replace_messages: list[Message] | None = None,
    ) -> Message:
        if replace_messages:
            self.message_repository.delete_messages(replace_messages)

        assistant_message = Message(
            workspace_id=self.workspace_id,
            user_id=self.user_id,
            conversation_id=conversation.id,
            role="assistant",
            content=content,
            input_tokens=input_tokens,
            output_tokens=output_tokens,
            citations=citations_dicts,
            tool_calls=tool_calls_dicts or [],
        )
        self.db.add(assistant_message)
        conversation.model = model
        conversation.updated_at = datetime.now(UTC)
        self.db.commit()
        self.db.refresh(assistant_message)
        return assistant_message

    def _build_chat_response(
        self,
        *,
        assistant_message: Message,
        model: str,
        input_tokens: int,
        output_tokens: int,
        citations_dicts: list[dict],
        tool_calls_dicts: list[dict],
        pending_confirmations: list[dict] | None = None,
    ) -> ChatResponse:
        return ChatResponse(
            message_id=assistant_message.id,
            role="assistant",
            content=assistant_message.content,
            model=model,
            usage=TokenUsage(
                input_tokens=input_tokens,
                output_tokens=output_tokens,
            ),
            citations=[ChatCitation(**c) for c in citations_dicts],
            tool_calls=[ToolCallBadgeResponse(**tc) for tc in tool_calls_dicts],
            pending_confirmations=[
                PendingConfirmationPayload(**item)
                for item in (pending_confirmations or [])
            ],
        )

    def respond(
        self,
        payload: ChatRequest,
        *,
        client_ip: str | None = None,
    ) -> ChatResponse:
        conversation, history, model = self._prepare_turn(payload)
        (
            tools,
            tool_executor,
            search_mode,
            fallback_enabled,
            search_service,
            pending_confirmations,
        ) = self._prepare_tools(
            requested_ids=payload.enabled_tools,
            client_ip=client_ip,
            client_timezone=payload.client_timezone,
            client_location=payload.client_location,
            model=model,
            requested_search_mode=payload.search_mode,
            approved_action_tokens=payload.approved_action_tokens,
        )
        generated, retrieved = self.pipeline.run(
            model=model,
            query=payload.message,
            history=history,
            tools=tools,
            tool_executor=tool_executor,
            search_mode=search_mode,
            force_web_search=payload.force_web_search,
            fallback_enabled=fallback_enabled,
            search_service=search_service,
        )
        citations_dicts = merge_citation_dicts(
            retrieved.to_citations(),
            list(generated.citations),
        )
        tool_calls_dicts = list(generated.tool_calls)
        assistant_message = self._persist_assistant_turn(
            conversation=conversation,
            model=generated.model,
            content=generated.content,
            input_tokens=generated.input_tokens,
            output_tokens=generated.output_tokens,
            citations_dicts=citations_dicts,
            tool_calls_dicts=tool_calls_dicts,
        )

        logger.info(
            "Completed chat turn",
            extra={"user_id": self.user_id, "code": "CHAT_COMPLETED"},
        )

        return self._build_chat_response(
            assistant_message=assistant_message,
            model=generated.model,
            input_tokens=generated.input_tokens,
            output_tokens=generated.output_tokens,
            citations_dicts=citations_dicts,
            tool_calls_dicts=tool_calls_dicts,
            pending_confirmations=pending_confirmations,
        )

    def regenerate(
        self,
        payload: RegenerateRequest,
        *,
        client_ip: str | None = None,
    ) -> ChatResponse:
        conversation, history, query, model, trailing = self._prepare_regenerate(payload)
        (
            tools,
            tool_executor,
            search_mode,
            fallback_enabled,
            search_service,
            pending_confirmations,
        ) = self._prepare_tools(
            requested_ids=payload.enabled_tools,
            client_ip=client_ip,
            client_timezone=payload.client_timezone,
            client_location=payload.client_location,
            model=model,
            requested_search_mode=payload.search_mode,
            approved_action_tokens=payload.approved_action_tokens,
        )
        generated, retrieved = self.pipeline.run(
            model=model,
            query=query,
            history=history,
            tools=tools,
            tool_executor=tool_executor,
            search_mode=search_mode,
            force_web_search=payload.force_web_search,
            fallback_enabled=fallback_enabled,
            search_service=search_service,
        )
        citations_dicts = merge_citation_dicts(
            retrieved.to_citations(),
            list(generated.citations),
        )
        tool_calls_dicts = list(generated.tool_calls)
        assistant_message = self._persist_assistant_turn(
            conversation=conversation,
            model=generated.model,
            content=generated.content,
            input_tokens=generated.input_tokens,
            output_tokens=generated.output_tokens,
            citations_dicts=citations_dicts,
            tool_calls_dicts=tool_calls_dicts,
            replace_messages=trailing,
        )

        return self._build_chat_response(
            assistant_message=assistant_message,
            model=generated.model,
            input_tokens=generated.input_tokens,
            output_tokens=generated.output_tokens,
            citations_dicts=citations_dicts,
            tool_calls_dicts=tool_calls_dicts,
            pending_confirmations=pending_confirmations,
        )

    def _stream_pipeline(
        self,
        *,
        conversation: Conversation,
        model: str,
        query: str,
        history: list[dict[str, str]],
        tools: list[WorkspaceToolSpec] | None = None,
        tool_executor: ToolExecutor | None = None,
        search_mode: SearchMode = "automatic",
        force_web_search: bool = False,
        fallback_enabled: bool = True,
        search_service: SearchService | None = None,
        replace_messages: list[Message] | None = None,
        pending_confirmations: list[dict] | None = None,
    ) -> Iterator[str]:
        chunk_iter, retrieved = self.pipeline.stream(
            model=model,
            query=query,
            history=history,
            tools=tools,
            tool_executor=tool_executor,
            search_mode=search_mode,
            force_web_search=force_web_search,
            fallback_enabled=fallback_enabled,
            search_service=search_service,
        )
        base_citations = retrieved.to_citations()

        def event_stream() -> Iterator[str]:
            parts: list[str] = []
            tool_calls_dicts: list[dict] = []
            live_web_citations: list[dict] = []
            input_tokens = 0
            output_tokens = 0

            try:
                for chunk in chunk_iter:
                    if chunk.tool_call is not None:
                        tool_calls_dicts.append(chunk.tool_call)
                        yield f"data: {json.dumps({'type': 'tool_call', 'tool_call': chunk.tool_call})}\n\n"
                    if chunk.citations is not None:
                        live_web_citations = merge_citation_dicts(
                            live_web_citations,
                            list(chunk.citations),
                        )
                        merged_live = merge_citation_dicts(base_citations, live_web_citations)
                        yield f"data: {json.dumps({'type': 'citations', 'citations': merged_live})}\n\n"
                    if chunk.delta:
                        parts.append(chunk.delta)
                        yield f"data: {json.dumps({'type': 'delta', 'content': chunk.delta})}\n\n"
                    if chunk.input_tokens:
                        input_tokens = chunk.input_tokens
                    if chunk.output_tokens:
                        output_tokens = chunk.output_tokens

                full_content = "".join(parts)
                final_citations = merge_citation_dicts(base_citations, live_web_citations)
                assistant_message = self._persist_assistant_turn(
                    conversation=conversation,
                    model=model,
                    content=full_content,
                    input_tokens=input_tokens,
                    output_tokens=output_tokens,
                    citations_dicts=final_citations,
                    tool_calls_dicts=tool_calls_dicts,
                    replace_messages=replace_messages,
                )

                if pending_confirmations:
                    yield (
                        f"data: {json.dumps({'type': 'confirmation_required', 'confirmations': pending_confirmations})}\n\n"
                    )

                done_payload = {
                    "type": "done",
                    "message_id": assistant_message.id,
                    "role": "assistant",
                    "content": assistant_message.content,
                    "model": model,
                    "usage": {
                        "input_tokens": input_tokens,
                        "output_tokens": output_tokens,
                    },
                    "citations": final_citations,
                    "tool_calls": tool_calls_dicts,
                    "pending_confirmations": pending_confirmations or [],
                }
                yield f"data: {json.dumps(done_payload)}\n\n"
            except AppError as exc:
                yield f"data: {json.dumps({'type': 'error', 'code': exc.code, 'detail': exc.message})}\n\n"
            except Exception:
                logger.exception("Unexpected streaming error")
                yield f"data: {json.dumps({'type': 'error', 'code': 'STREAM_ERROR', 'detail': 'Unable to complete response stream'})}\n\n"

        return event_stream()

    def stream_respond(
        self,
        payload: ChatRequest,
        *,
        client_ip: str | None = None,
    ) -> Iterator[str]:
        conversation, history, model = self._prepare_turn(payload)
        (
            tools,
            tool_executor,
            search_mode,
            fallback_enabled,
            search_service,
            pending_confirmations,
        ) = self._prepare_tools(
            requested_ids=payload.enabled_tools,
            client_ip=client_ip,
            client_timezone=payload.client_timezone,
            client_location=payload.client_location,
            model=model,
            requested_search_mode=payload.search_mode,
            approved_action_tokens=payload.approved_action_tokens,
        )
        return self._stream_pipeline(
            conversation=conversation,
            model=model,
            query=payload.message,
            history=history,
            tools=tools,
            tool_executor=tool_executor,
            search_mode=search_mode,
            force_web_search=payload.force_web_search,
            fallback_enabled=fallback_enabled,
            search_service=search_service,
            pending_confirmations=pending_confirmations,
        )

    def stream_regenerate(
        self,
        payload: RegenerateRequest,
        *,
        client_ip: str | None = None,
    ) -> Iterator[str]:
        conversation, history, query, model, trailing = self._prepare_regenerate(payload)
        (
            tools,
            tool_executor,
            search_mode,
            fallback_enabled,
            search_service,
            pending_confirmations,
        ) = self._prepare_tools(
            requested_ids=payload.enabled_tools,
            client_ip=client_ip,
            client_timezone=payload.client_timezone,
            client_location=payload.client_location,
            model=model,
            requested_search_mode=payload.search_mode,
            approved_action_tokens=payload.approved_action_tokens,
        )
        return self._stream_pipeline(
            conversation=conversation,
            model=model,
            query=query,
            history=history,
            tools=tools,
            tool_executor=tool_executor,
            search_mode=search_mode,
            force_web_search=payload.force_web_search,
            fallback_enabled=fallback_enabled,
            search_service=search_service,
            replace_messages=trailing,
            pending_confirmations=pending_confirmations,
        )
