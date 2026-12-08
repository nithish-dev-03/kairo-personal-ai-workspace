from collections.abc import Sequence

from sqlalchemy import select
from sqlalchemy.orm import Session

from kairo_api.models import Message


class ConversationRepository:
    def __init__(
        self,
        db: Session,
        workspace_id: str,
        user_id: str,
    ):
        self.db = db
        self.workspace_id = workspace_id
        self.user_id = user_id

    def list_messages(self, conversation_id: str) -> Sequence[Message]:
        statement = (
            select(Message)
            .where(
                Message.workspace_id == self.workspace_id,
                Message.user_id == self.user_id,
                Message.conversation_id == conversation_id,
            )
            .order_by(Message.created_at.asc(), Message.id.asc())
        )
        return self.db.scalars(statement).all()

    def add_message(
        self,
        *,
        conversation_id: str,
        role: str,
        content: str,
        input_tokens: int = 0,
        output_tokens: int = 0,
        citations: list[dict] | None = None,
        tool_calls: list[dict] | None = None,
        attachments: list[dict] | None = None,
    ) -> Message:
        message = Message(
            workspace_id=self.workspace_id,
            user_id=self.user_id,
            conversation_id=conversation_id,
            role=role,
            content=content,
            input_tokens=input_tokens,
            output_tokens=output_tokens,
            citations=citations or [],
            tool_calls=tool_calls or [],
            attachments=attachments or [],
        )
        self.db.add(message)
        self.db.commit()
        self.db.refresh(message)
        return message

    def get_message(self, *, conversation_id: str, message_id: str) -> Message | None:
        statement = select(Message).where(
            Message.workspace_id == self.workspace_id,
            Message.user_id == self.user_id,
            Message.conversation_id == conversation_id,
            Message.id == message_id,
        )
        return self.db.scalar(statement)

    def delete_messages(self, messages: Sequence[Message]) -> None:
        if not messages:
            return
        for msg in messages:
            self.db.delete(msg)
        self.db.flush()
