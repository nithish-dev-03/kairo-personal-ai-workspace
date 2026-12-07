"""FastAPI authentication and resource ownership authorization dependencies."""

from typing import Annotated

from fastapi import Depends
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from sqlalchemy.orm import Session

from kairo_api.db import get_db
from kairo_api.errors import AppError
from kairo_api.models import User
from kairo_api.security import decode_access_token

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
    """Resolve and validate the authenticated user strictly from the Bearer JWT."""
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

    if not user.is_active:
        raise AppError(
            code="USER_INACTIVE",
            message="User account is inactive",
            status_code=403,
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


CurrentUser = Annotated[User, Depends(get_current_user)]
