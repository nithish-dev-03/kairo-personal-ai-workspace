"""Authentication service handling registration, login, JWT rotation, and resets."""

import re
from datetime import UTC, datetime, timedelta
from uuid import uuid4

from sqlalchemy import select
from sqlalchemy.orm import Session

from kairo_api.config import get_settings
from kairo_api.errors import AppError
from kairo_api.models import (
    Notification,
    PasswordResetToken,
    PermissionScope,
    PlatformRole,
    PlatformSetting,
    RefreshToken,
    Role,
    User,
    Workspace,
    WorkspaceRole,
)
from kairo_api.security import (
    create_access_token,
    generate_opaque_token,
    hash_password,
    hash_token,
    verify_password,
)
from kairo_api.services.email_service import (
    EmailDeliveryService,
    LoggingEmailDeliveryService,
)
from kairo_api.services.rbac_service import (
    assign_user_role_record,
    ensure_rbac_seeded_if_needed,
)


def _slugify(value: str) -> str:
    cleaned = re.sub(r"[^a-z0-9]+", "-", value.lower()).strip("-")
    return cleaned or "workspace"


class AuthService:
    def __init__(
        self,
        db: Session,
        email_service: EmailDeliveryService | None = None,
    ):
        self.db = db
        self.email_service = email_service or LoggingEmailDeliveryService()

    def _issue_session_tokens(self, user: User) -> tuple[str, str, int]:
        settings = get_settings()
        access_token, expires_in = create_access_token(
            user_id=user.id,
            workspace_id=user.workspace_id,
            auth_version=int(getattr(user, "auth_version", 1) or 1),
        )
        raw_refresh = generate_opaque_token()
        refresh_record = RefreshToken(
            user_id=user.id,
            token_hash=hash_token(raw_refresh),
            expires_at=datetime.now(UTC)
            + timedelta(days=settings.jwt_refresh_token_expire_days),
        )
        self.db.add(refresh_record)
        return access_token, raw_refresh, expires_in

    def register(
        self,
        *,
        email: str,
        password: str,
        name: str,
        workspace_name: str | None = None,
        workspace_slug: str | None = None,
    ) -> tuple[User, str, str, int]:
        ensure_rbac_seeded_if_needed(self.db)
        platform_setting = self.db.get(PlatformSetting, "default")
        if platform_setting is not None and not platform_setting.allow_public_registration:
            raise AppError(
                code="REGISTRATION_DISABLED",
                message="Public registration is currently disabled by platform administrators",
                status_code=403,
            )

        normalized_email = email.strip().lower()
        existing = self.db.scalar(
            select(User).where(User.email == normalized_email)
        )
        if existing is not None:
            raise AppError(
                code="EMAIL_ALREADY_EXISTS",
                message="An account with this email already exists",
                status_code=409,
            )

        user_id = str(uuid4())
        workspace_id = str(uuid4())
        ws_name = (workspace_name or f"{name.strip()}'s Workspace").strip()
        base_slug = _slugify(workspace_slug or ws_name)
        unique_slug = f"{base_slug}-{user_id[:6]}"

        # Platform identity is always normal USER; workspace ownership is strictly scoped to this new workspace.
        user = User(
            id=user_id,
            email=normalized_email,
            password_hash=hash_password(password),
            name=name.strip(),
            role=WorkspaceRole.OWNER,
            platform_role=PlatformRole.USER,
            auth_version=1,
            workspace_id=workspace_id,
            workspace_name=ws_name,
            workspace_slug=unique_slug,
            is_active=True,
            is_verified=True,
            last_login_at=datetime.now(UTC),
        )
        workspace = Workspace(
            id=workspace_id,
            owner_id=user_id,
            name=ws_name,
            slug=unique_slug,
        )
        welcome_notification = Notification(
            user_id=user_id,
            workspace_id=workspace_id,
            title="Welcome to Kairo Workspace",
            description="Configure your encrypted Google Gemini API key in Settings to unlock live AI and RAG.",
            category="system",
            action_route="/settings?tab=providers",
        )

        self.db.add(user)
        self.db.flush()
        self.db.add(workspace)
        self.db.flush()

        platform_user_role = self.db.scalar(select(Role).where(Role.slug == "platform_user"))
        ws_owner_role = self.db.scalar(select(Role).where(Role.slug == "workspace_owner"))
        if platform_user_role is not None:
            assign_user_role_record(
                self.db,
                user_id=user_id,
                role=platform_user_role,
                scope=PermissionScope.PLATFORM,
                scope_id=None,
                assigned_by=None,
            )
        if ws_owner_role is not None:
            assign_user_role_record(
                self.db,
                user_id=user_id,
                role=ws_owner_role,
                scope=PermissionScope.WORKSPACE,
                scope_id=workspace_id,
                assigned_by=None,
            )

        self.db.add(welcome_notification)
        access_token, refresh_token, expires_in = self._issue_session_tokens(user)
        self.db.commit()
        self.db.refresh(user)

        return user, access_token, refresh_token, expires_in

    def login(self, *, email: str, password: str) -> tuple[User, str, str, int]:
        normalized_email = email.strip().lower()
        user = self.db.scalar(
            select(User).where(User.email == normalized_email)
        )
        if user is None or not verify_password(password, user.password_hash):
            raise AppError(
                code="INVALID_CREDENTIALS",
                message="Invalid email or password",
                status_code=401,
            )
        if not user.is_active or user.suspended_at is not None:
            raise AppError(
                code="ACCOUNT_SUSPENDED",
                message="User account is suspended or inactive",
                status_code=403,
            )

        user.last_login_at = datetime.now(UTC)
        access_token, refresh_token, expires_in = self._issue_session_tokens(user)
        self.db.commit()
        self.db.refresh(user)
        return user, access_token, refresh_token, expires_in

    def refresh(self, *, refresh_token: str) -> tuple[User, str, str, int]:
        digest = hash_token(refresh_token)
        record = self.db.scalar(
            select(RefreshToken).where(RefreshToken.token_hash == digest)
        )
        now = datetime.now(UTC)
        if record is None or record.revoked_at is not None:
            raise AppError(
                code="INVALID_REFRESH_TOKEN",
                message="Refresh token is invalid or revoked",
                status_code=401,
            )

        expires_at = record.expires_at
        if expires_at.tzinfo is None:
            expires_at = expires_at.replace(tzinfo=UTC)
        if expires_at <= now:
            raise AppError(
                code="REFRESH_TOKEN_EXPIRED",
                message="Refresh token has expired",
                status_code=401,
            )

        user = self.db.get(User, record.user_id)
        if user is None or not user.is_active or user.suspended_at is not None:
            raise AppError(
                code="ACCOUNT_SUSPENDED" if (user and (not user.is_active or user.suspended_at)) else "INVALID_REFRESH_TOKEN",
                message="User account is suspended or no longer active",
                status_code=403 if (user and (not user.is_active or user.suspended_at)) else 401,
            )

        # Rotate refresh token on every use
        record.revoked_at = now
        access_token, new_refresh, expires_in = self._issue_session_tokens(user)
        self.db.commit()
        return user, access_token, new_refresh, expires_in

    def logout(self, *, user_id: str, refresh_token: str | None = None) -> None:
        now = datetime.now(UTC)
        if refresh_token:
            record = self.db.scalar(
                select(RefreshToken).where(
                    RefreshToken.token_hash == hash_token(refresh_token),
                    RefreshToken.user_id == user_id,
                )
            )
            if record is not None and record.revoked_at is None:
                record.revoked_at = now
        else:
            tokens = self.db.scalars(
                select(RefreshToken).where(
                    RefreshToken.user_id == user_id,
                    RefreshToken.revoked_at.is_(None),
                )
            ).all()
            for token in tokens:
                token.revoked_at = now
        self.db.commit()

    def request_password_reset(self, *, email: str) -> str | None:
        normalized_email = email.strip().lower()
        user = self.db.scalar(select(User).where(User.email == normalized_email))
        if user is None:
            return None

        raw_token = generate_opaque_token()
        reset_record = PasswordResetToken(
            user_id=user.id,
            token_hash=hash_token(raw_token),
            expires_at=datetime.now(UTC) + timedelta(minutes=15),
        )
        self.db.add(reset_record)
        self.db.commit()
        self.email_service.send_password_reset_email(email=user.email, token=raw_token)
        # Only return token in test/development environments for integration verification
        return raw_token if get_settings().environment in ("development", "test") else None

    def reset_password(self, *, token: str, new_password: str) -> None:
        record = self.db.scalar(
            select(PasswordResetToken).where(
                PasswordResetToken.token_hash == hash_token(token)
            )
        )
        now = datetime.now(UTC)
        if record is None or record.used_at is not None:
            raise AppError(
                code="INVALID_RESET_TOKEN",
                message="Password reset token is invalid or already used",
                status_code=400,
            )
        expires_at = record.expires_at
        if expires_at.tzinfo is None:
            expires_at = expires_at.replace(tzinfo=UTC)
        if expires_at <= now:
            raise AppError(
                code="RESET_TOKEN_EXPIRED",
                message="Password reset token has expired",
                status_code=400,
            )

        user = self.db.get(User, record.user_id)
        if user is None:
            raise AppError(code="USER_NOT_FOUND", message="User not found", status_code=404)

        user.password_hash = hash_password(new_password)
        user.auth_version = int(getattr(user, "auth_version", 1) or 1) + 1
        record.used_at = now
        # Revoke active refresh tokens after password change
        active_tokens = self.db.scalars(
            select(RefreshToken).where(
                RefreshToken.user_id == user.id,
                RefreshToken.revoked_at.is_(None),
            )
        ).all()
        for rt in active_tokens:
            rt.revoked_at = now
        self.db.commit()
