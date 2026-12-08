"""User-scoped encrypted provider credential management and live Gemini model catalog."""

import logging
import time
from datetime import UTC, datetime

import httpx
from sqlalchemy import select
from sqlalchemy.orm import Session

from kairo_api.ai.chat.context_budget import model_budget_cache
from kairo_api.config import get_settings
from kairo_api.errors import AppError
from kairo_api.models import ProviderCredential, User
from kairo_api.schemas import (
    GeminiVoiceResponse,
    GoogleModelResponse,
    ProviderSettingsUpdate,
)
from kairo_api.security import decrypt_secret, encrypt_secret, mask_secret

logger = logging.getLogger("kairo_api.providers")

GEMINI_MODELS_URL = "https://generativelanguage.googleapis.com/v1beta/models"
GEMINI_VOICES_URL = "https://generativelanguage.googleapis.com/v1beta/voices"


class ProviderCircuitBreaker:
    """Short failure cooldown per user to protect against repeated upstream outages."""

    def __init__(self, failure_threshold: int = 3, cooldown_seconds: float = 30.0):
        self.failure_threshold = failure_threshold
        self.cooldown_seconds = cooldown_seconds
        self._failures: dict[str, int] = {}
        self._open_until: dict[str, float] = {}

    def ensure_closed(self, key: str) -> None:
        until = self._open_until.get(key)
        if until is not None and time.monotonic() < until:
            raise AppError(
                code="PROVIDER_COOLDOWN",
                message="Gemini provider is temporarily cooling down after repeated upstream errors. Please retry shortly.",
                status_code=503,
            )

    def record_success(self, key: str) -> None:
        self._failures.pop(key, None)
        self._open_until.pop(key, None)

    def record_failure(self, key: str) -> None:
        count = self._failures.get(key, 0) + 1
        self._failures[key] = count
        if count >= self.failure_threshold:
            self._open_until[key] = time.monotonic() + self.cooldown_seconds

    def reset(self) -> None:
        self._failures.clear()
        self._open_until.clear()


provider_circuit_breaker = ProviderCircuitBreaker()


def fetch_gemini_model_catalog(api_key: str) -> list[dict]:
    """
    Fetch live Gemini models supporting generateContent.

    Uses configured timeouts, retries only transient network/5xx errors,
    and never retries invalid API keys (400/401/403).
    """
    settings = get_settings()
    timeout = settings.gemini_request_timeout_seconds
    max_retries = settings.gemini_max_retries

    last_exc: Exception | None = None
    for attempt in range(max_retries + 1):
        try:
            with httpx.Client(timeout=timeout) as client:
                response = client.get(
                    GEMINI_MODELS_URL,
                    params={"pageSize": 1000},
                    headers={
                        "x-goog-api-key": api_key,
                        "Accept": "application/json",
                    },
                )
        except httpx.TimeoutException as exc:
            last_exc = exc
            if attempt < max_retries:
                time.sleep(0.2 * (attempt + 1))
                continue
            raise AppError(
                code="GEMINI_TIMEOUT",
                message="Timed out while contacting Google Gemini model catalog",
                status_code=504,
            ) from exc
        except httpx.RequestError as exc:
            last_exc = exc
            if attempt < max_retries:
                time.sleep(0.2 * (attempt + 1))
                continue
            raise AppError(
                code="GEMINI_UNREACHABLE",
                message="Unable to reach Google Gemini API",
                status_code=502,
            ) from exc

        if response.status_code in (400, 401, 403):
            try:
                response_body = response.json()
                google_error = (
                    response_body.get("error", {})
                    if isinstance(response_body, dict)
                    else {}
                )
                if not isinstance(google_error, dict):
                    google_error = {}
                google_message = str(
                    google_error.get("message", "Unknown Google API error")
                )
                google_status = str(google_error.get("status", "UNKNOWN"))
            except (ValueError, TypeError):
                google_message = "Unable to parse Google error response"
                google_status = "UNKNOWN"

            # Upstream error text is diagnostic data; never allow it to leak
            # the user's credential into application logs.
            google_message = google_message.replace(api_key, "[REDACTED]")[:500]
            google_status = google_status[:100]
            logger.error(
                "Gemini API key validation failed",
                extra={
                    "google_status_code": response.status_code,
                    "google_status": google_status,
                    "google_message": google_message,
                },
            )
            raise AppError(
                code="INVALID_PROVIDER_KEY",
                message="Google rejected the provided Gemini API key",
                status_code=400,
            )

        if response.status_code == 429 or response.status_code >= 500:
            if attempt < max_retries:
                time.sleep(0.2 * (attempt + 1))
                continue
            raise AppError(
                code="GEMINI_UPSTREAM_ERROR",
                message="Google Gemini service is temporarily unavailable",
                status_code=502,
            )

        if response.status_code >= 400:
            raise AppError(
                code="GEMINI_UPSTREAM_ERROR",
                message="Google Gemini returned an unexpected error",
                status_code=502,
            )

        body = response.json()
        return [
            model
            for model in body.get("models", [])
            if "generateContent" in model.get("supportedGenerationMethods", [])
        ]

    raise AppError(
        code="GEMINI_UPSTREAM_ERROR",
        message="Unable to fetch live Gemini model catalog",
        status_code=502,
    ) from last_exc


def fetch_gemini_voice_catalog(
    api_key: str,
    *,
    language_code: str = "",
    search: str = "",
    page_size: int = 100,
) -> list[dict]:
    """Fetch live Gemini TTS voices from /v1beta/voices with optional filters."""
    settings = get_settings()
    timeout = settings.gemini_request_timeout_seconds
    params: list[tuple[str, str]] = [("pageSize", str(max(1, min(page_size, 300))))]
    if language_code.strip():
        params.append(("language_code", language_code.strip()))
    if search.strip():
        params.append(("search", search.strip()))

    try:
        with httpx.Client(timeout=timeout) as client:
            response = client.get(
                GEMINI_VOICES_URL,
                params=params,
                headers={
                    "x-goog-api-key": api_key,
                    "Accept": "application/json",
                },
            )
    except httpx.TimeoutException as exc:
        raise AppError(
            code="GEMINI_TIMEOUT",
            message="Timed out while fetching Gemini TTS voices",
            status_code=504,
        ) from exc
    except httpx.RequestError as exc:
        raise AppError(
            code="GEMINI_UNREACHABLE",
            message="Unable to reach Google Gemini voices API",
            status_code=502,
        ) from exc

    if response.status_code in (400, 401, 403):
        raise AppError(
            code="INVALID_PROVIDER_KEY",
            message="Google rejected the provided Gemini API key",
            status_code=400,
        )
    if response.status_code >= 400:
        raise AppError(
            code="GEMINI_UPSTREAM_ERROR",
            message="Unable to fetch live Gemini voices",
            status_code=502,
        )
    return list(response.json().get("voices", []))


class ProviderService:
    """Manages user-scoped encrypted Gemini credentials and live model discovery."""

    def __init__(self, db: Session, user: User):
        self.db = db
        self.user = user

    def get_credential(self) -> ProviderCredential | None:
        return self.db.scalar(
            select(ProviderCredential).where(
                ProviderCredential.user_id == self.user.id,
                ProviderCredential.provider == "gemini",
            )
        )

    def _get_or_create_credential(self) -> ProviderCredential:
        cred = self.get_credential()
        if cred is None:
            cred = ProviderCredential(
                user_id=self.user.id,
                provider="gemini",
                selected_model="",
            )
            self.db.add(cred)
        return cred

    def _fetch_catalog_with_breaker(self, api_key: str) -> list[dict]:
        cb_key = f"gemini:{self.user.id}"
        provider_circuit_breaker.ensure_closed(cb_key)
        try:
            catalog = fetch_gemini_model_catalog(api_key)
        except AppError as exc:
            if exc.code in ("GEMINI_TIMEOUT", "GEMINI_UNREACHABLE", "GEMINI_UPSTREAM_ERROR"):
                provider_circuit_breaker.record_failure(cb_key)
            raise
        provider_circuit_breaker.record_success(cb_key)
        return catalog

    def save_gemini(self, payload: ProviderSettingsUpdate) -> ProviderCredential:
        cred = self._get_or_create_credential()

        if payload.api_key:
            raw_key = payload.api_key.strip()
        elif cred.encrypted_api_key:
            raw_key = decrypt_secret(cred.encrypted_api_key)
        else:
            raise AppError(
                code="PROVIDER_NOT_CONFIGURED",
                message="Gemini API key is required before configuring provider settings",
                status_code=400,
            )

        try:
            catalog = self._fetch_catalog_with_breaker(raw_key)
        except AppError as exc:
            if cred.id and cred.encrypted_api_key:
                cred.last_error = exc.message
                self.db.commit()
            raise

        if not catalog:
            raise AppError(
                code="NO_SUPPORTED_MODELS",
                message="No Gemini models supporting generateContent are available for this key",
                status_code=502,
            )

        live_names = [
            str(model.get("name", "")).removeprefix("models/")
            for model in catalog
        ]
        requested = (payload.selected_model or cred.selected_model or "").strip()
        selected_model = requested if requested in live_names else live_names[0]

        cred.encrypted_api_key = encrypt_secret(raw_key)
        cred.masked_api_key = mask_secret(raw_key)
        cred.selected_model = selected_model
        cred.last_validated_at = datetime.now(UTC)
        cred.last_error = None

        self.db.commit()
        self.db.refresh(cred)
        provider_circuit_breaker.record_success(f"gemini:{self.user.id}")
        logger.info("Saved encrypted Gemini credential", extra={"user_id": self.user.id})
        return cred

    def remove_gemini(self) -> None:
        cred = self.get_credential()
        if cred is not None:
            self.db.delete(cred)
            self.db.commit()
        provider_circuit_breaker.record_success(f"gemini:{self.user.id}")

    def api_key(self) -> str:
        cred = self.get_credential()
        if cred is None or not cred.encrypted_api_key:
            raise AppError(
                code="PROVIDER_NOT_CONFIGURED",
                message="Gemini provider is not configured for this user",
                status_code=400,
            )
        return decrypt_secret(cred.encrypted_api_key)

    def validate_gemini(self) -> ProviderCredential:
        cred = self.get_credential()
        if cred is None or not cred.encrypted_api_key:
            raise AppError(
                code="PROVIDER_NOT_CONFIGURED",
                message="Gemini provider is not configured",
                status_code=400,
            )

        raw_key = decrypt_secret(cred.encrypted_api_key)
        try:
            catalog = self._fetch_catalog_with_breaker(raw_key)
            if not catalog:
                raise AppError(
                    code="NO_SUPPORTED_MODELS",
                    message="No Gemini models supporting generateContent are available",
                    status_code=502,
                )
        except AppError as exc:
            cred.last_error = exc.message[:1000]
            self.db.commit()
            raise

        live_names = [
            str(model.get("name", "")).removeprefix("models/")
            for model in catalog
        ]
        if cred.selected_model not in live_names:
            cred.selected_model = live_names[0]

        cred.last_validated_at = datetime.now(UTC)
        cred.last_error = None
        self.db.commit()
        self.db.refresh(cred)
        return cred

    def list_models(self) -> list[GoogleModelResponse]:
        raw_key = self.api_key()
        cred = self.get_credential()
        try:
            catalog = self._fetch_catalog_with_breaker(raw_key)
        except AppError as exc:
            if cred is not None:
                cred.last_error = exc.message[:1000]
                self.db.commit()
            raise

        if not catalog:
            raise AppError(
                code="NO_SUPPORTED_MODELS",
                message="No Gemini models supporting generateContent are available",
                status_code=502,
            )

        result = [
            GoogleModelResponse(
                name=str(model.get("name", "")).removeprefix("models/"),
                display_name=str(model.get("displayName", model.get("name", ""))),
                description=str(model.get("description", "")),
                input_token_limit=model.get("inputTokenLimit"),
                output_token_limit=model.get("outputTokenLimit"),
                supported_generation_methods=list(
                    model.get("supportedGenerationMethods", [])
                ),
            )
            for model in catalog
        ]
        model_budget_cache.put_catalog(
            self.user.id,
            [(m.name, m.input_token_limit, m.output_token_limit) for m in result],
        )
        return result

    def resolve_model(self, requested_model: str) -> str:
        """Return requested_model if live, otherwise fall back to a live supported model."""
        available = self.list_models()
        names = [model.name for model in available]
        if requested_model and requested_model in names:
            return requested_model

        cred = self.get_credential()
        if cred and cred.selected_model in names:
            return cred.selected_model

        if not names:
            raise AppError(
                code="NO_SUPPORTED_MODELS",
                message="No Gemini models supporting generateContent are available",
                status_code=502,
            )
        return names[0]

    def resolve_tts_model(self, requested_model: str) -> str:
        """Resolve a live Gemini TTS model, preferring dedicated TTS models."""
        available = self.list_models()
        names = [model.name for model in available]
        if requested_model and requested_model in names:
            return requested_model

        preferred = (
            "gemini-3.8-flash-tts",
            "gemini-3.8-flash-lite-tts",
            "gemini-2.5-flash-preview-tts",
            "gemini-2.5-pro-preview-tts",
        )
        for candidate in preferred:
            if candidate in names:
                return candidate

        for name in names:
            if "tts" in name.lower():
                return name
        return self.resolve_model(requested_model)

    def list_voices(
        self,
        *,
        language_code: str = "",
        search: str = "",
        page_size: int = 100,
    ) -> list[GeminiVoiceResponse]:
        raw_key = self.api_key()
        cb_key = f"gemini:{self.user.id}"
        provider_circuit_breaker.ensure_closed(cb_key)
        try:
            voices = fetch_gemini_voice_catalog(
                raw_key,
                language_code=language_code,
                search=search,
                page_size=page_size,
            )
        except AppError as exc:
            if exc.code in ("GEMINI_TIMEOUT", "GEMINI_UNREACHABLE", "GEMINI_UPSTREAM_ERROR"):
                provider_circuit_breaker.record_failure(cb_key)
            raise
        provider_circuit_breaker.record_success(cb_key)

        return [
            GeminiVoiceResponse(
                id=str(v.get("id", "")),
                display_name=str(v.get("display_name") or v.get("id") or ""),
                language_code=str(v.get("language_code", "")),
                accent=str(v.get("accent", "")),
                gender=str(v.get("gender", "")),
                pitch=str(v.get("pitch", "")),
                persona=str(v.get("persona", "")),
                description=str(v.get("description", "")),
                voice_type=str(v.get("type", "prebuilt")),
            )
            for v in voices
            if v.get("id")
        ]
