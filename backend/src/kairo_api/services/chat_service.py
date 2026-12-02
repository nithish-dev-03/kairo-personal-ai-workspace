import json
import logging
from collections.abc import Callable, Iterator
from datetime import UTC, datetime

from sqlalchemy.orm import Session

from kairo_api.ai.chat.pipeline import ChatPipeline
from kairo_api.ai.embeddings.base import EmbeddingProvider
from kairo_api.ai.providers.base import ChatProvider, ToolExecutor
from kairo_api.ai.retrieval.pgvector_retriever import PgVectorRetriever
from kairo_api.ai.tools import ToolExecutionContext, WorkspaceToolSpec, execute_tool
from kairo_api.errors import AppError
from kairo_api.models import Conversation, Message
from kairo_api.repositories import ConversationRepository, Repository
from kairo_api.schemas import (
    ChatCitation,
    ChatRequest,
    ChatResponse,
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
    ) -> tuple[list[WorkspaceToolSpec], ToolExecutor]:
        tools = self.tool_service.get_enabled_specs(requested_ids)
        context = ToolExecutionContext(
            workspace_id=self.workspace_id,
            user_id=self.user_id,
            client_ip=client_ip,
            client_timezone=client_timezone,
            client_location=client_location,
        )

        def executor(tool_id: str, args: dict | None = None):
            return execute_tool(tool_id, context, args)

        return tools, executor

    def _resolve_model(self, conversation: Conversation, requested: str) -> str:
        chosen = requested or conversation.model
        return self.model_resolver(chosen) if self.model_resolver else chosen

    def _prepare_turn(
        self,
        payload: ChatRequest,
    ) -> tuple[Conversation, list[dict[str, str]], str]:
        conversation = self.conversation_repository.get_or_forbid(
            payload.conversation_id,
            resource_name="Conversation",
        )
        model = self._resolve_model(conversation, payload.model)

        self.message_repository.add_message(
            conversation_id=conversation.id,
            role="user",
            content=payload.message,
        )

        stored_messages = self.message_repository.list_messages(
            conversation_id=conversation.id
        )
        history = [
            {"role": message.role, "content": message.content}
            for message in stored_messages
        ]

        return conversation, history, model

    def _prepare_regenerate(
        self,
        payload: RegenerateRequest,
    ) -> tuple[Conversation, list[dict[str, str]], str, str, list[Message]]:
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
            history = [
                {"role": message.role, "content": message.content}
                for message in stored_messages[: target_idx + 1]
            ]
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
        history = [
            {"role": message.role, "content": message.content}
            for message in stored_messages[: last_user_idx + 1]
        ]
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
        )

    def respond(
        self,
        payload: ChatRequest,
        *,
        client_ip: str | None = None,
    ) -> ChatResponse:
        conversation, history, model = self._prepare_turn(payload)
        tools, tool_executor = self._prepare_tools(
            requested_ids=payload.enabled_tools,
            client_ip=client_ip,
            client_timezone=payload.client_timezone,
            client_location=payload.client_location,
        )
        generated, retrieved = self.pipeline.run(
            model=model,
            query=payload.message,
            history=history,
            tools=tools,
            tool_executor=tool_executor,
        )
        citations_dicts = retrieved.to_citations()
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
        )

    def regenerate(
        self,
        payload: RegenerateRequest,
        *,
        client_ip: str | None = None,
    ) -> ChatResponse:
        conversation, history, query, model, trailing = self._prepare_regenerate(payload)
        tools, tool_executor = self._prepare_tools(
            requested_ids=payload.enabled_tools,
            client_ip=client_ip,
            client_timezone=payload.client_timezone,
            client_location=payload.client_location,
        )
        generated, retrieved = self.pipeline.run(
            model=model,
            query=query,
            history=history,
            tools=tools,
            tool_executor=tool_executor,
        )
        citations_dicts = retrieved.to_citations()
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
        replace_messages: list[Message] | None = None,
    ) -> Iterator[str]:
        chunk_iter, retrieved = self.pipeline.stream(
            model=model,
            query=query,
            history=history,
            tools=tools,
            tool_executor=tool_executor,
        )
        citations_dicts = retrieved.to_citations()

        def event_stream() -> Iterator[str]:
            parts: list[str] = []
            tool_calls_dicts: list[dict] = []
            input_tokens = 0
            output_tokens = 0

            try:
                for chunk in chunk_iter:
                    if chunk.tool_call is not None:
                        tool_calls_dicts.append(chunk.tool_call)
                        yield f"data: {json.dumps({'type': 'tool_call', 'tool_call': chunk.tool_call})}\n\n"
                    if chunk.delta:
                        parts.append(chunk.delta)
                        yield f"data: {json.dumps({'type': 'delta', 'content': chunk.delta})}\n\n"
                    if chunk.input_tokens:
                        input_tokens = chunk.input_tokens
                    if chunk.output_tokens:
                        output_tokens = chunk.output_tokens

                full_content = "".join(parts)
                assistant_message = self._persist_assistant_turn(
                    conversation=conversation,
                    model=model,
                    content=full_content,
                    input_tokens=input_tokens,
                    output_tokens=output_tokens,
                    citations_dicts=citations_dicts,
                    tool_calls_dicts=tool_calls_dicts,
                    replace_messages=replace_messages,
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
                    "citations": citations_dicts,
                    "tool_calls": tool_calls_dicts,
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
        tools, tool_executor = self._prepare_tools(
            requested_ids=payload.enabled_tools,
            client_ip=client_ip,
            client_timezone=payload.client_timezone,
            client_location=payload.client_location,
        )
        return self._stream_pipeline(
            conversation=conversation,
            model=model,
            query=payload.message,
            history=history,
            tools=tools,
            tool_executor=tool_executor,
        )

    def stream_regenerate(
        self,
        payload: RegenerateRequest,
        *,
        client_ip: str | None = None,
    ) -> Iterator[str]:
        conversation, history, query, model, trailing = self._prepare_regenerate(payload)
        tools, tool_executor = self._prepare_tools(
            requested_ids=payload.enabled_tools,
            client_ip=client_ip,
            client_timezone=payload.client_timezone,
            client_location=payload.client_location,
        )
        return self._stream_pipeline(
            conversation=conversation,
            model=model,
            query=query,
            history=history,
            tools=tools,
            tool_executor=tool_executor,
            replace_messages=trailing,
        )
