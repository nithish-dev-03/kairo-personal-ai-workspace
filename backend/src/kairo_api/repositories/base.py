from collections.abc import Sequence

from sqlalchemy import Select, func, select
from sqlalchemy.orm import Session

from kairo_api.errors import AppError
from kairo_api.models import WorkspaceScoped


class Repository[ModelT: WorkspaceScoped]:
    """Base repository enforcing user and workspace isolation on every query."""

    def __init__(
        self,
        db: Session,
        model: type[ModelT],
        workspace_id: str,
        user_id: str,
    ):
        self.db = db
        self.model = model
        self.workspace_id = workspace_id
        self.user_id = user_id

    def _scoped(self, statement: Select) -> Select:
        return statement.where(
            self.model.workspace_id == self.workspace_id,
            self.model.user_id == self.user_id,
        )

    def list(
        self,
        *,
        offset: int = 0,
        limit: int = 50,
    ) -> tuple[Sequence[ModelT], int]:
        order_col = getattr(self.model, "created_at", None) or self.model.updated_at
        statement = select(self.model).order_by(order_col.desc()).offset(offset).limit(limit)
        items = self.db.scalars(self._scoped(statement)).all()
        count_statement = self._scoped(select(func.count()).select_from(self.model))
        total = self.db.scalar(count_statement) or 0
        return items, total

    def get(self, item_id: str) -> ModelT | None:
        statement = select(self.model).where(self.model.id == item_id)
        return self.db.scalar(self._scoped(statement))

    def get_or_forbid(self, item_id: str, *, resource_name: str = "Resource") -> ModelT:
        """
        Fetch a resource verifying ownership.

        Returns 403 if the record exists under another user/workspace, or 404 if missing.
        """
        item = self.db.get(self.model, item_id)
        if item is None:
            raise AppError(
                code="NOT_FOUND",
                message=f"{resource_name} not found",
                status_code=404,
            )
        if item.user_id != self.user_id or item.workspace_id != self.workspace_id:
            raise AppError(
                code="FORBIDDEN",
                message=f"You do not have access to this {resource_name.lower()}",
                status_code=403,
            )
        return item

    def add(self, item: ModelT) -> ModelT:
        item.workspace_id = self.workspace_id
        item.user_id = self.user_id
        self.db.add(item)
        self.db.commit()
        self.db.refresh(item)
        return item

    def delete(self, item: ModelT) -> None:
        if item.user_id != self.user_id or item.workspace_id != self.workspace_id:
            raise AppError(
                code="FORBIDDEN",
                message="You do not have permission to delete this resource",
                status_code=403,
            )
        self.db.delete(item)
        self.db.commit()
