from typing import Annotated

from fastapi import APIRouter, Depends, Request, Response, status
from sqlalchemy.orm import Session

from kairo_api.auth import CurrentUser
from kairo_api.config import get_settings
from kairo_api.db import get_db
from kairo_api.middleware import rate_limiter
from kairo_api.routes.users import build_user_response
from kairo_api.schemas import (
    AuthResponse,
    ForgotPasswordRequest,
    ForgotPasswordResponse,
    LoginRequest,
    LogoutRequest,
    RefreshRequest,
    RegisterRequest,
    ResetPasswordRequest,
    UserResponse,
)
from kairo_api.services.auth_service import AuthService

auth_router = APIRouter(prefix="/api/v1/auth", tags=["auth"])
DbSession = Annotated[Session, Depends(get_db)]


def get_auth_service(db: DbSession) -> AuthService:
    return AuthService(db)


AuthServiceDependency = Annotated[AuthService, Depends(get_auth_service)]


def _enforce_auth_rate_limit(request: Request) -> None:
    client_ip = request.client.host if request.client else "unknown"
    settings = get_settings()
    rate_limiter.check(f"auth:{client_ip}", settings.rate_limit_auth_per_minute)


@auth_router.post("/register", response_model=AuthResponse, status_code=status.HTTP_201_CREATED)
def register(
    payload: RegisterRequest,
    request: Request,
    service: AuthServiceDependency,
) -> AuthResponse:
    _enforce_auth_rate_limit(request)
    user, access_token, refresh_token, expires_in = service.register(
        email=payload.email,
        password=payload.password,
        name=payload.name,
        workspace_name=payload.workspace_name,
        workspace_slug=payload.workspace_slug,
    )
    return AuthResponse(
        access_token=access_token,
        refresh_token=refresh_token,
        expires_in=expires_in,
        user=build_user_response(service.db, user),
    )


@auth_router.post("/login", response_model=AuthResponse)
def login(
    payload: LoginRequest,
    request: Request,
    service: AuthServiceDependency,
) -> AuthResponse:
    _enforce_auth_rate_limit(request)
    user, access_token, refresh_token, expires_in = service.login(
        email=payload.email,
        password=payload.password,
    )
    return AuthResponse(
        access_token=access_token,
        refresh_token=refresh_token,
        expires_in=expires_in,
        user=build_user_response(service.db, user),
    )


@auth_router.post("/refresh", response_model=AuthResponse)
def refresh_tokens(
    payload: RefreshRequest,
    service: AuthServiceDependency,
) -> AuthResponse:
    user, access_token, refresh_token, expires_in = service.refresh(
        refresh_token=payload.refresh_token
    )
    return AuthResponse(
        access_token=access_token,
        refresh_token=refresh_token,
        expires_in=expires_in,
        user=build_user_response(service.db, user),
    )


@auth_router.post("/logout", status_code=status.HTTP_204_NO_CONTENT)
def logout(
    user: CurrentUser,
    service: AuthServiceDependency,
    payload: LogoutRequest | None = None,
) -> Response:
    service.logout(
        user_id=user.id,
        refresh_token=payload.refresh_token if payload else None,
    )
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@auth_router.get("/me", response_model=UserResponse)
def get_authenticated_user(
    user: CurrentUser,
    db: DbSession,
) -> UserResponse:
    return build_user_response(db, user)


@auth_router.post("/forgot-password", response_model=ForgotPasswordResponse)
def forgot_password(
    payload: ForgotPasswordRequest,
    request: Request,
    service: AuthServiceDependency,
) -> ForgotPasswordResponse:
    _enforce_auth_rate_limit(request)
    token = service.request_password_reset(email=payload.email)
    return ForgotPasswordResponse(
        message="If an account exists for that email, reset instructions have been queued.",
        reset_token=token,
    )


@auth_router.post("/reset-password", status_code=status.HTTP_204_NO_CONTENT)
def reset_password(
    payload: ResetPasswordRequest,
    service: AuthServiceDependency,
) -> Response:
    service.reset_password(token=payload.token, new_password=payload.new_password)
    return Response(status_code=status.HTTP_204_NO_CONTENT)
