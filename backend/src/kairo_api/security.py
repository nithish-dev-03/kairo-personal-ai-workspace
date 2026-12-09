"""Cryptographic helpers for password hashing, JWT tokens, and encrypted secrets."""

import hashlib
import secrets
from datetime import UTC, datetime, timedelta
from typing import Any

import jwt
from argon2 import PasswordHasher
from argon2.exceptions import VerifyMismatchError
from cryptography.fernet import Fernet, InvalidToken
from jwt import InvalidTokenError

from kairo_api.config import get_settings
from kairo_api.errors import AppError

_password_hasher = PasswordHasher()


def hash_password(password: str) -> str:
    """Hash a plaintext password using Argon2id."""
    return _password_hasher.hash(password)


def verify_password(password: str, password_hash: str) -> bool:
    """Verify a plaintext password against a stored Argon2 hash."""
    try:
        return _password_hasher.verify(password_hash, password)
    except VerifyMismatchError:
        return False


def hash_token(token: str) -> str:
    """One-way SHA-256 digest for storing refresh and password reset tokens."""
    return hashlib.sha256(token.encode("utf-8")).hexdigest()


def generate_opaque_token() -> str:
    """Generate a URL-safe high-entropy random token."""
    return secrets.token_urlsafe(48)


def create_access_token(
    *,
    user_id: str,
    workspace_id: str,
    auth_version: int = 1,
) -> tuple[str, int]:
    """Mint a signed short-lived JWT access token bound to current auth_version."""
    settings = get_settings()
    now = datetime.now(UTC)
    expires_delta = timedelta(minutes=settings.jwt_access_token_expire_minutes)
    exp = now + expires_delta
    payload: dict[str, Any] = {
        "sub": user_id,
        "wid": workspace_id,
        "av": auth_version,
        "type": "access",
        "iat": int(now.timestamp()),
        "exp": int(exp.timestamp()),
    }
    token = jwt.encode(payload, settings.jwt_secret_key, algorithm=settings.jwt_algorithm)
    return token, int(expires_delta.total_seconds())


def decode_access_token(token: str) -> dict[str, Any]:
    """Verify and decode a JWT access token; raise 401 AppError on failure."""
    settings = get_settings()
    try:
        payload = jwt.decode(
            token,
            settings.jwt_secret_key,
            algorithms=[settings.jwt_algorithm],
            options={"require": ["sub", "wid", "type", "exp"]},
        )
    except InvalidTokenError as exc:
        raise AppError(
            code="INVALID_TOKEN",
            message="Invalid or expired authentication token",
            status_code=401,
        ) from exc

    if payload.get("type") != "access":
        raise AppError(
            code="INVALID_TOKEN_TYPE",
            message="Invalid authentication token type",
            status_code=401,
        )
    return payload


def _fernet() -> Fernet:
    key = get_settings().encryption_key
    return Fernet(key.encode("utf-8"))


def encrypt_secret(value: str) -> str:
    """Encrypt a sensitive credential using Fernet authenticated encryption."""
    return _fernet().encrypt(value.encode("utf-8")).decode("utf-8")


def decrypt_secret(value: str) -> str:
    """Decrypt a stored Fernet-encrypted credential in memory."""
    try:
        return _fernet().decrypt(value.encode("utf-8")).decode("utf-8")
    except InvalidToken as exc:
        raise AppError(
            code="CREDENTIAL_DECRYPTION_FAILED",
            message="Stored provider credential could not be decrypted with the current key",
            status_code=500,
        ) from exc


def mask_secret(value: str) -> str:
    """Return a non-reversible masked representation for UI confirmation."""
    if len(value) <= 8:
        return "••••••••"
    return f"{value[:4]}••••••••{value[-4:]}"
