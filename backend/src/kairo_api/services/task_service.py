from datetime import UTC, datetime

from sqlalchemy import func, or_, select
from sqlalchemy.orm import Session

from kairo_api.errors import AppError
from kairo_api.models import Task
from kairo_api.repositories import Repository
from kairo_api.schemas import TaskCreate, TaskUpdate


class TaskService:
    def __init__(self, db: Session, workspace_id: str, user_id: str):
        self.db = db
        self.workspace_id = workspace_id
        self.user_id = user_id
        self.repository = Repository(
            db=db,
            model=Task,
            workspace_id=workspace_id,
            user_id=user_id,
        )

    def list(
        self,
        offset: int,
        limit: int,
        *,
        status: str | None = None,
        priority: str | None = None,
        q: str | None = None,
    ):
        filters = [
            Task.workspace_id == self.workspace_id,
            Task.user_id == self.user_id,
        ]
        if status:
            filters.append(Task.status == status)
        if priority:
            filters.append(Task.priority == priority)
        if q and q.strip():
            term = f"%{q.strip()}%"
            filters.append(
                or_(
                    Task.title.ilike(term),
                    Task.description.ilike(term),
                )
            )

        stmt = (
            select(Task)
            .where(*filters)
            .order_by(Task.created_at.desc())
            .offset(offset)
            .limit(limit)
        )
        items = self.db.scalars(stmt).all()
        total = self.db.scalar(select(func.count()).select_from(Task).where(*filters)) or 0
        return items, total

    def get(self, task_id: str) -> Task:
        return self.repository.get_or_forbid(task_id, resource_name="Task")

    def create(self, payload: TaskCreate) -> Task:
        data = payload.model_dump()
        clean_title = data["title"].strip()
        if not clean_title:
            raise AppError(
                code="INVALID_TASK_TITLE",
                message="Task title cannot be blank",
                status_code=400,
            )
        data["title"] = clean_title
        task = Task(**data)
        return self.repository.add(task)

    def update(self, task_id: str, payload: TaskUpdate) -> Task:
        task = self.get(task_id)
        changes = payload.model_dump(exclude_unset=True)
        if "title" in changes and changes["title"] is not None:
            clean_title = changes["title"].strip()
            if not clean_title:
                raise AppError(
                    code="INVALID_TASK_TITLE",
                    message="Task title cannot be blank",
                    status_code=400,
                )
            changes["title"] = clean_title

        for field, value in changes.items():
            setattr(task, field, value)

        task.updated_at = datetime.now(UTC)
        self.db.commit()
        self.db.refresh(task)
        return task

    def delete(self, task_id: str) -> None:
        task = self.get(task_id)
        self.repository.delete(task)
