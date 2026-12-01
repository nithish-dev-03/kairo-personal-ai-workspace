from collections.abc import Sequence
from datetime import UTC, datetime

from sqlalchemy.orm import Session

from kairo_api.errors import AppError
from kairo_api.models import Conversation, Message
from kairo_api.repositories import ConversationRepository, Repository
from kairo_api.schemas import ConversationCreate, ConversationUpdate, MessageUpdate


class ConversationService:
    def __init__(self, db: Session, workspace_id: str, user_id: str):
        self.db = db
        self.repository = Repository(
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

    def list(self, offset: int, limit: int):
        return self.repository.list(offset=offset, limit=limit)

    def get(self, conversation_id: str) -> Conversation:
        return self.repository.get_or_forbid(
            conversation_id,
            resource_name="Conversation",
        )

    def get_messages(self, conversation_id: str) -> Sequence[Message]:
        self.get(conversation_id)
        return self.message_repository.list_messages(conversation_id=conversation_id)

    def create(self, payload: ConversationCreate) -> Conversation:
        conversation = Conversation(**payload.model_dump())
        return self.repository.add(conversation)

    def update(
        self,
        conversation_id: str,
        payload: ConversationUpdate,
    ) -> Conversation:
        conversation = self.get(conversation_id)
        changes = payload.model_dump(exclude_unset=True)

        for field, value in changes.items():
            setattr(conversation, field, value)

        conversation.updated_at = datetime.now(UTC)
        self.db.commit()
        self.db.refresh(conversation)
        return conversation

    def delete(self, conversation_id: str) -> None:
        conversation = self.get(conversation_id)
        self.repository.delete(conversation)

    def _get_message(self, conversation_id: str, message_id: str) -> tuple[Conversation, Message]:
        conversation = self.get(conversation_id)
        message = self.message_repository.get_message(
            conversation_id=conversation.id,
            message_id=message_id,
        )
        if message is None:
            raise AppError(
                code="MESSAGE_NOT_FOUND",
                message="Message not found",
                status_code=404,
            )
        return conversation, message

    def update_message(
        self,
        conversation_id: str,
        message_id: str,
        payload: MessageUpdate,
    ) -> Message:
        conversation, message = self._get_message(conversation_id, message_id)
        if message.role != "user":
            raise AppError(
                code="INVALID_EDIT_TARGET",
                message="Only user messages can be edited",
                status_code=400,
            )
        clean = payload.content.strip()
        if not clean:
            raise AppError(
                code="EMPTY_MESSAGE",
                message="Message content cannot be blank",
                status_code=400,
            )
        message.content = clean
        conversation.updated_at = datetime.now(UTC)
        self.db.commit()
        self.db.refresh(message)
        return message

    def delete_message(self, conversation_id: str, message_id: str) -> None:
        conversation, message = self._get_message(conversation_id, message_id)
        self.db.delete(message)
        conversation.updated_at = datetime.now(UTC)
        self.db.commit()
