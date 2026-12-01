from datetime import UTC, datetime

from sqlalchemy.orm import Session

from kairo_api.models import Task
from kairo_api.repositories import Repository
from kairo_api.schemas import TaskCreate, TaskUpdate


class TaskService:
    def __init__(self, db: Session, workspace_id: str, user_id: str):
        self.db = db
        self.repository = Repository(
            db=db,
            model=Task,
            workspace_id=workspace_id,
            user_id=user_id,
        )

    def list(self, offset: int, limit: int):
        return self.repository.list(offset=offset, limit=limit)

    def get(self, task_id: str) -> Task:
        return self.repository.get_or_forbid(task_id, resource_name="Task")

    def create(self, payload: TaskCreate) -> Task:
        task = Task(**payload.model_dump())
        return self.repository.add(task)

    def update(self, task_id: str, payload: TaskUpdate) -> Task:
        task = self.get(task_id)
        changes = payload.model_dump(exclude_unset=True)

        for field, value in changes.items():
            setattr(task, field, value)

        task.updated_at = datetime.now(UTC)
        self.db.commit()
        self.db.refresh(task)
        return task

    def delete(self, task_id: str) -> None:
        task = self.get(task_id)
        self.repository.delete(task)
