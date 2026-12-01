from collections.abc import Sequence

from sqlalchemy import select
from sqlalchemy.orm import Session

from kairo_api.models import Memory
from kairo_api.repositories.base import Repository


class MemoryRepository(Repository[Memory]):
    def __init__(self, db: Session, workspace_id: str, user_id: str):
        super().__init__(db=db, model=Memory, workspace_id=workspace_id, user_id=user_id)

    def list_by_category(
        self,
        *,
        category: str | None = None,
        offset: int = 0,
        limit: int = 50,
    ) -> Sequence[Memory]:
        stmt = select(Memory).order_by(Memory.created_at.desc()).offset(offset).limit(limit)
        if category and category != "all":
            stmt = stmt.where(Memory.category == category)
        return self.db.scalars(self._scoped(stmt)).all()
