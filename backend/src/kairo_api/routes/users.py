from typing import Annotated

from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session

from kairo_api.auth import CurrentUser, verify_workspace_permission
from kairo_api.db import get_db
from kairo_api.models import User, Workspace
from kairo_api.schemas import UserResponse, UserUpdate
from kairo_api.services.rbac_service import resolve_user_rbac_summary

user_router = APIRouter(prefix="/api/v1/users", tags=["users"])
DbSession = Annotated[Session, Depends(get_db)]

_SELF_SERVICE_ALLOWED_FIELDS = frozenset({"name", "workspace_name", "workspace_slug"})


def build_user_response(db: Session, user: User) -> UserResponse:
    summary = resolve_user_rbac_summary(db, user)
    return UserResponse(
        id=user.id,
        workspace_id=user.workspace_id,
        email=user.email,
        name=user.name,
        role=summary.workspace_role,
        platform_role=summary.platform_role,
        platform_roles=summary.platform_role_slugs,
        workspace_role=summary.workspace_role,
        permissions=summary.permissions,
        workspace_name=user.workspace_name,
        workspace_slug=user.workspace_slug,
        is_active=user.is_active,
        is_verified=user.is_verified,
        suspended_at=user.suspended_at,
        created_at=user.created_at,
        last_login_at=user.last_login_at,
    )


@user_router.get("/me", response_model=UserResponse)
def get_me(user: CurrentUser, db: DbSession) -> UserResponse:
    return build_user_response(db, user)


@user_router.put("/me", response_model=UserResponse)
def update_me(
    payload: UserUpdate,
    user: CurrentUser,
    db: DbSession,
) -> UserResponse:
    changes = payload.model_dump(exclude_unset=True)
    for field, value in changes.items():
        if field in _SELF_SERVICE_ALLOWED_FIELDS and value is not None:
            setattr(user, field, value.strip() if isinstance(value, str) else value)

    if "workspace_name" in changes or "workspace_slug" in changes:
        verify_workspace_permission(db, user, user.workspace_id, "workspace.update")
        workspace = db.get(Workspace, user.workspace_id)
        if workspace is not None:
            if "workspace_name" in changes:
                workspace.name = user.workspace_name
            if "workspace_slug" in changes:
                workspace.slug = user.workspace_slug

    db.commit()
    db.refresh(user)
    return build_user_response(db, user)
