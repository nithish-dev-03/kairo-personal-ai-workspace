"""FastAPI authentication, RBAC permission, and resource ownership dependencies."""

from collections.abc import Callable
from typing import Annotated

from fastapi import Depends
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from sqlalchemy.orm import Session

from kairo_api.db import get_db
from kairo_api.errors import AppError
from kairo_api.models import PlatformRole, User
from kairo_api.security import decode_access_token
from kairo_api.services.rbac_service import (
    resolve_effective_platform_permissions,
    resolve_effective_workspace_permissions,
)

DbSession = Annotated[Session, Depends(get_db)]

# Declares an HTTP Bearer security scheme in OpenAPI so Swagger UI exposes
# the Authorize button. JWT verification remains in decode_access_token().
bearer_scheme = HTTPBearer(auto_error=False)


def get_current_user(
    db: DbSession,
    credentials: Annotated[
        HTTPAuthorizationCredentials | None,
        Depends(bearer_scheme),
    ],
) -> User:
    """Resolve and validate the authenticated user strictly from the Bearer JWT + DB freshness."""
    if credentials is None or credentials.scheme.lower() != "bearer":
        raise AppError(
            code="AUTHENTICATION_REQUIRED",
            message="Authentication credentials were not provided",
            status_code=401,
        )

    token = credentials.credentials.strip()
    if not token:
        raise AppError(
            code="AUTHENTICATION_REQUIRED",
            message="Authentication credentials were not provided",
            status_code=401,
        )

    payload = decode_access_token(token)
    user_id = str(payload["sub"])
    user = db.get(User, user_id)

    if user is None:
        raise AppError(
            code="USER_NOT_FOUND",
            message="Authenticated user no longer exists",
            status_code=401,
        )

    if not user.is_active or user.suspended_at is not None:
        raise AppError(
            code="ACCOUNT_SUSPENDED",
            message="User account is suspended or inactive",
            status_code=403,
        )

    token_auth_version = int(payload.get("av", 1) or 1)
    current_auth_version = int(getattr(user, "auth_version", 1) or 1)
    if token_auth_version != current_auth_version:
        raise AppError(
            code="TOKEN_REVOKED",
            message="Session has been invalidated due to a security or role update",
            status_code=401,
        )

    return user


def require_owner(resource_user_id: str, current_user: User) -> None:
    """Verify the authenticated user owns the target resource."""
    if resource_user_id != current_user.id:
        raise AppError(
            code="FORBIDDEN",
            message="You do not have permission to access this resource",
            status_code=403,
        )


def require_workspace_member(resource_workspace_id: str, current_user: User) -> None:
    """Verify the authenticated user belongs to the resource's workspace."""
    if resource_workspace_id != current_user.workspace_id:
        raise AppError(
            code="FORBIDDEN",
            message="You do not have permission to access this workspace resource",
            status_code=403,
        )


def require_permission(permission_slug: str) -> Callable[..., User]:
    """Dependency requiring a server-resolved platform permission."""

    def _dependency(user: Annotated[User, Depends(get_current_user)], db: DbSession) -> User:
        perms = resolve_effective_platform_permissions(db, user)
        if permission_slug not in perms:
            raise AppError(
                code="FORBIDDEN",
                message=f"Missing required platform permission: {permission_slug}",
                status_code=403,
            )
        return user

    return _dependency


def require_any_permission(*permission_slugs: str) -> Callable[..., User]:
    """Dependency requiring at least one of the specified platform permissions."""

    def _dependency(user: Annotated[User, Depends(get_current_user)], db: DbSession) -> User:
        perms = resolve_effective_platform_permissions(db, user)
        if not any(slug in perms for slug in permission_slugs):
            raise AppError(
                code="FORBIDDEN",
                message="You do not have permission to access this administrative capability",
                status_code=403,
            )
        return user

    return _dependency


def require_platform_owner(
    user: Annotated[User, Depends(get_current_user)],
    db: DbSession,
) -> User:
    """Dependency restricting access strictly to active Platform Owners."""
    perms = resolve_effective_platform_permissions(db, user)
    if user.platform_role != PlatformRole.OWNER or "admins.manage" not in perms:
        raise AppError(
            code="OWNER_REQUIRED",
            message="Platform Owner authority is required for this operation",
            status_code=403,
        )
    return user


def verify_workspace_permission(
    db: Session,
    current_user: User,
    workspace_id: str,
    permission_slug: str,
) -> None:
    """Verify workspace membership and workspace-scoped permission."""
    require_workspace_member(workspace_id, current_user)
    perms = resolve_effective_workspace_permissions(db, current_user, workspace_id)
    if permission_slug not in perms:
        raise AppError(
            code="FORBIDDEN",
            message=f"Missing workspace permission: {permission_slug}",
            status_code=403,
        )


CurrentUser = Annotated[User, Depends(get_current_user)]
