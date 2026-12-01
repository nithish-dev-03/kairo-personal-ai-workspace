from sqlalchemy import select
from sqlalchemy.orm import Session

from kairo_api.models import Notification
from kairo_api.repositories import Repository


class NotificationService:
    def __init__(self, db: Session, workspace_id: str, user_id: str):
        self.db = db
        self.workspace_id = workspace_id
        self.user_id = user_id
        self.repository = Repository(
            db=db,
            model=Notification,
            workspace_id=workspace_id,
            user_id=user_id,
        )

    def list(self, offset: int, limit: int):
        return self.repository.list(offset=offset, limit=limit)

    def get(self, notification_id: str) -> Notification:
        return self.repository.get_or_forbid(
            notification_id,
            resource_name="Notification",
        )

    def mark_read(self, notification_id: str) -> Notification:
        notification = self.get(notification_id)
        notification.read = True
        self.db.commit()
        self.db.refresh(notification)
        return notification

    def mark_all_read(self) -> None:
        notifications = self.db.scalars(
            select(Notification).where(
                Notification.workspace_id == self.workspace_id,
                Notification.user_id == self.user_id,
                Notification.read.is_(False),
            )
        ).all()
        for notification in notifications:
            notification.read = True
        self.db.commit()

    def clear_all(self) -> None:
        notifications = self.db.scalars(
            select(Notification).where(
                Notification.workspace_id == self.workspace_id,
                Notification.user_id == self.user_id,
            )
        ).all()
        for notification in notifications:
            self.db.delete(notification)
        self.db.commit()
