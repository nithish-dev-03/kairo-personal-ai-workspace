from __future__ import annotations

import base64
import hashlib
import secrets
import threading
import time
from dataclasses import dataclass, field
from datetime import UTC, datetime, timedelta
from urllib.parse import urlencode, urlsplit
from uuid import uuid4

import httpx
import jwt
from jwt import InvalidTokenError

from kairo_api.config import get_settings
from kairo_api.errors import AppError

GITHUB_OAUTH_AUTHORIZE_URL = "https://github.com/login/oauth/authorize"
GITHUB_OAUTH_TOKEN_URL = "https://github.com/login/oauth/access_token"

_OAUTH_STATE_TTL_MINUTES = 10
_STATE_REPLAY_CACHE_MAX = 1024
_state_lock = threading.Lock()
_consumed_nonces: dict[str, float] = {}


@dataclass(slots=True)
class OAuthTokenBundle:
    access_token: str
    refresh_token: str | None = None
    token_type: str = "bearer"
    scopes: list[str] = field(default_factory=list)
    expires_at: datetime | None = None
    refresh_expires_at: datetime | None = None


def is_github_oauth_configured() -> bool:
    settings = get_settings()
    return bool(
        settings.github_oauth_client_id.strip() and settings.github_oauth_client_secret.strip()
    )


def _allowed_frontend_origins() -> set[str]:
    settings = get_settings()
    allowed: set[str] = set()
    for raw in [settings.frontend_app_url, *settings.cors_origins]:
        parsed = urlsplit(raw.strip())
        if parsed.scheme in {"http", "https"} and parsed.netloc:
            allowed.add(f"{parsed.scheme}://{parsed.netloc}".lower())
    return allowed


def resolve_oauth_redirect_uri() -> str:
    settings = get_settings()
    configured = settings.github_oauth_redirect_uri.strip()
    if configured:
        parsed = urlsplit(configured)
        if parsed.scheme not in {"http", "https"} or not parsed.netloc:
            raise AppError(
                code="INVALID_OAUTH_REDIRECT_URI",
                message="Configured GitHub OAuth redirect URI is invalid.",
                status_code=500,
            )
        return configured

    base = settings.frontend_app_url.strip().rstrip("/") or "http://localhost:5173"
    return f"{base}/integrations/github"


def validate_frontend_return_url(candidate: str | None = None) -> str:
    default_url = f"{get_settings().frontend_app_url.strip().rstrip('/') or 'http://localhost:5173'}/integrations/github"
    if not candidate:
        return default_url
    parsed = urlsplit(candidate.strip())
    if parsed.scheme not in {"http", "https"} or not parsed.netloc:
        raise AppError(
            code="INVALID_REDIRECT_URL",
            message="Redirect destination must be an allowed application URL.",
            status_code=400,
        )
    origin = f"{parsed.scheme}://{parsed.netloc}".lower()
    if origin not in _allowed_frontend_origins():
        raise AppError(
            code="UNTRUSTED_REDIRECT_ORIGIN",
            message="Redirect URL origin is not in allowed workspace origins.",
            status_code=400,
        )
    return candidate.strip()


def _pkce_challenge(verifier: str) -> str:
    digest = hashlib.sha256(verifier.encode("ascii")).digest()
    return base64.urlsafe_b64encode(digest).decode("ascii").rstrip("=")


def build_github_authorize_url(
    *,
    user_id: str,
    workspace_id: str,
    return_to: str | None = None,
) -> str:
    if not is_github_oauth_configured():
        raise AppError(
            code="GITHUB_OAUTH_NOT_CONFIGURED",
            message=(
                "GitHub OAuth application credentials are not configured on this server. "
                "Use a Fine-grained Personal Access Token or configure GITHUB_OAUTH_CLIENT_ID and GITHUB_OAUTH_CLIENT_SECRET."
            ),
            status_code=400,
        )

    settings = get_settings()
    safe_return = validate_frontend_return_url(return_to)
    redirect_uri = resolve_oauth_redirect_uri()
    verifier = secrets.token_urlsafe(64)
    challenge = _pkce_challenge(verifier)
    now = datetime.now(UTC)
    exp = now + timedelta(minutes=_OAUTH_STATE_TTL_MINUTES)

    state_token = jwt.encode(
        {
            "sub": user_id,
            "wid": workspace_id,
            "type": "github_oauth_state",
            "nonce": str(uuid4()),
            "cv": verifier,
            "redirect_uri": redirect_uri,
            "return_to": safe_return,
            "iat": int(now.timestamp()),
            "exp": int(exp.timestamp()),
        },
        settings.jwt_secret_key,
        algorithm=settings.jwt_algorithm,
    )

    params = urlencode(
        {
            "client_id": settings.github_oauth_client_id.strip(),
            "redirect_uri": redirect_uri,
            "scope": "read:user repo read:org",
            "state": state_token,
            "code_challenge": challenge,
            "code_challenge_method": "S256",
        }
    )
    return f"{GITHUB_OAUTH_AUTHORIZE_URL}?{params}"


def verify_and_consume_oauth_state(
    state: str,
    *,
    user_id: str,
    workspace_id: str,
) -> tuple[str, str, str]:
    settings = get_settings()
    try:
        payload = jwt.decode(
            state,
            settings.jwt_secret_key,
            algorithms=[settings.jwt_algorithm],
            options={"require": ["sub", "wid", "type", "nonce", "cv", "exp"]},
        )
    except InvalidTokenError as exc:
        raise AppError(
            code="INVALID_OAUTH_STATE",
            message="OAuth authorization state is invalid or expired. Please restart connecting GitHub.",
            status_code=400,
        ) from exc

    if payload.get("type") != "github_oauth_state":
        raise AppError(
            code="INVALID_OAUTH_STATE",
            message="OAuth state token type mismatch.",
            status_code=400,
        )
    if payload.get("sub") != user_id or payload.get("wid") != workspace_id:
        raise AppError(
            code="OAUTH_STATE_USER_MISMATCH",
            message="OAuth authorization does not match the signed-in workspace user.",
            status_code=403,
        )

    nonce = str(payload["nonce"])
    exp_ts = float(payload["exp"])
    now_ts = time.time()
    with _state_lock:
        expired_keys = [k for k, ts in _consumed_nonces.items() if ts <= now_ts]
        for k in expired_keys:
            _consumed_nonces.pop(k, None)
        if nonce in _consumed_nonces:
            raise AppError(
                code="OAUTH_STATE_REPLAYED",
                message="OAuth authorization state has already been used. Please reconnect.",
                status_code=400,
            )
        if len(_consumed_nonces) >= _STATE_REPLAY_CACHE_MAX:
            _consumed_nonces.clear()
        _consumed_nonces[nonce] = exp_ts

    return (
        str(payload["cv"]),
        str(payload.get("redirect_uri") or resolve_oauth_redirect_uri()),
        validate_frontend_return_url(str(payload.get("return_to") or "")),
    )


def _parse_token_bundle(data: dict) -> OAuthTokenBundle:
    access_token = str(data.get("access_token") or "").strip()
    if not access_token:
        error_desc = str(data.get("error_description") or data.get("error") or "OAuth exchange failed")
        raise AppError(
            code="GITHUB_OAUTH_EXCHANGE_FAILED",
            message=f"GitHub OAuth failed: {error_desc}",
            status_code=400,
        )

    now = datetime.now(UTC)
    expires_in = data.get("expires_in")
    refresh_expires_in = data.get("refresh_token_expires_in")
    expires_at = (
        now + timedelta(seconds=int(expires_in))
        if isinstance(expires_in, (int, float)) and expires_in > 0
        else None
    )
    refresh_expires_at = (
        now + timedelta(seconds=int(refresh_expires_in))
        if isinstance(refresh_expires_in, (int, float)) and refresh_expires_in > 0
        else None
    )
    raw_scope = str(data.get("scope") or "")
    scopes = [s.strip() for s in raw_scope.replace(",", " ").split() if s.strip()]
    refresh_token = str(data.get("refresh_token") or "").strip() or None
    return OAuthTokenBundle(
        access_token=access_token,
        refresh_token=refresh_token,
        token_type=str(data.get("token_type") or "bearer").lower(),
        scopes=scopes,
        expires_at=expires_at,
        refresh_expires_at=refresh_expires_at,
    )


def exchange_code_for_token(
    *,
    code: str,
    code_verifier: str,
    redirect_uri: str,
) -> OAuthTokenBundle:
    if not is_github_oauth_configured():
        raise AppError(
            code="GITHUB_OAUTH_NOT_CONFIGURED",
            message="GitHub OAuth application credentials are not configured.",
            status_code=400,
        )
    settings = get_settings()
    try:
        with httpx.Client(timeout=15.0) as client:
            resp = client.post(
                GITHUB_OAUTH_TOKEN_URL,
                headers={"Accept": "application/json", "User-Agent": "Kairo-Workspace/0.2"},
                data={
                    "client_id": settings.github_oauth_client_id.strip(),
                    "client_secret": settings.github_oauth_client_secret.strip(),
                    "code": code.strip(),
                    "redirect_uri": redirect_uri,
                    "code_verifier": code_verifier,
                },
            )
    except httpx.HTTPError as exc:
        raise AppError(
            code="GITHUB_OAUTH_NETWORK_ERROR",
            message="Failed to reach GitHub OAuth token endpoint.",
            status_code=502,
        ) from exc

    if resp.status_code >= 400:
        raise AppError(
            code="GITHUB_OAUTH_EXCHANGE_FAILED",
            message="GitHub rejected the authorization code exchange.",
            status_code=400,
        )
    return _parse_token_bundle(resp.json())


def refresh_oauth_token(refresh_token: str) -> OAuthTokenBundle:
    if not is_github_oauth_configured():
        raise AppError(
            code="GITHUB_AUTH_REQUIRED",
            message="GitHub session expired and OAuth client credentials are not configured for refresh.",
            status_code=401,
        )
    settings = get_settings()
    try:
        with httpx.Client(timeout=15.0) as client:
            resp = client.post(
                GITHUB_OAUTH_TOKEN_URL,
                headers={"Accept": "application/json", "User-Agent": "Kairo-Workspace/0.2"},
                data={
                    "client_id": settings.github_oauth_client_id.strip(),
                    "client_secret": settings.github_oauth_client_secret.strip(),
                    "grant_type": "refresh_token",
                    "refresh_token": refresh_token,
                },
            )
    except httpx.HTTPError as exc:
        raise AppError(
            code="GITHUB_AUTH_REQUIRED",
            message="Failed to refresh expired GitHub OAuth token.",
            status_code=401,
        ) from exc

    if resp.status_code >= 400:
        raise AppError(
            code="GITHUB_AUTH_REQUIRED",
            message="GitHub OAuth refresh token is invalid or expired. Please reconnect GitHub.",
            status_code=401,
        )
    return _parse_token_bundle(resp.json())
