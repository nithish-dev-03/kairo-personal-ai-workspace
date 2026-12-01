from typing import Annotated

from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session

from kairo_api.auth import CurrentUser
from kairo_api.db import get_db
from kairo_api.models import Workspace
from kairo_api.schemas import UserResponse, UserUpdate

user_router = APIRouter(prefix="/api/v1/users", tags=["users"])
DbSession = Annotated[Session, Depends(get_db)]


@user_router.get("/me", response_model=UserResponse)
def get_me(user: CurrentUser) -> UserResponse:
    return UserResponse.model_validate(user)


@user_router.put("/me", response_model=UserResponse)
def update_me(
    payload: UserUpdate,
    user: CurrentUser,
    db: DbSession,
) -> UserResponse:
    changes = payload.model_dump(exclude_unset=True)
    for field, value in changes.items():
        setattr(user, field, value)

    workspace = db.get(Workspace, user.workspace_id)
    if workspace is not None:
        if "workspace_name" in changes:
            workspace.name = user.workspace_name
        if "workspace_slug" in changes:
            workspace.slug = user.workspace_slug

    db.commit()
    db.refresh(user)
    return UserResponse.model_validate(user)
