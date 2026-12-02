from typing import Annotated, Literal

from fastapi import APIRouter, Depends, Query, Response, status
from sqlalchemy.orm import Session

from kairo_api.auth import CurrentUser
from kairo_api.db import get_db
from kairo_api.schemas import Page, TaskCreate, TaskResponse, TaskUpdate
from kairo_api.services import TaskService

tasks_router = APIRouter(prefix="/api/v1/tasks", tags=["tasks"])
DbSession = Annotated[Session, Depends(get_db)]


def get_task_service(db: DbSession, user: CurrentUser) -> TaskService:
    return TaskService(db=db, workspace_id=user.workspace_id, user_id=user.id)


TaskServiceDependency = Annotated[TaskService, Depends(get_task_service)]


@tasks_router.get("", response_model=Page)
def get_tasks(
    service: TaskServiceDependency,
    offset: int = Query(default=0, ge=0),
    limit: int = Query(default=50, ge=1, le=100),
    status_filter: Literal["today", "upcoming", "in_progress", "completed"] | None = Query(
        default=None, alias="status"
    ),
    priority: Literal["high", "medium", "low"] | None = Query(default=None),
    q: str | None = Query(default=None),
) -> Page:
    items, total = service.list(
        offset,
        limit,
        status=status_filter,
        priority=priority,
        q=q,
    )
    return Page(items=[TaskResponse.model_validate(item) for item in items], total=total)


@tasks_router.post("", response_model=TaskResponse, status_code=status.HTTP_201_CREATED)
def create_task(payload: TaskCreate, service: TaskServiceDependency) -> TaskResponse:
    return TaskResponse.model_validate(service.create(payload))


@tasks_router.get("/{task_id}", response_model=TaskResponse)
def get_task(task_id: str, service: TaskServiceDependency) -> TaskResponse:
    return TaskResponse.model_validate(service.get(task_id))


@tasks_router.patch("/{task_id}", response_model=TaskResponse)
def update_task(
    task_id: str,
    payload: TaskUpdate,
    service: TaskServiceDependency,
) -> TaskResponse:
    return TaskResponse.model_validate(service.update(task_id, payload))


@tasks_router.delete("/{task_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_task(task_id: str, service: TaskServiceDependency) -> Response:
    service.delete(task_id)
    return Response(status_code=status.HTTP_204_NO_CONTENT)
