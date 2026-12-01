from typing import Annotated

from fastapi import APIRouter, Depends, File, Form, Request, Response, UploadFile
from sqlalchemy.orm import Session

from kairo_api.ai.providers.gemini import GeminiChatProvider
from kairo_api.auth import CurrentUser
from kairo_api.db import get_db
from kairo_api.errors import AppError
from kairo_api.middleware import rate_limiter
from kairo_api.routes.chat import _build_chat_dependencies
from kairo_api.schemas import VoiceTranscribeResponse, VoiceTtsRequest

voice_router = APIRouter(
    prefix="/api/v1/voice",
    tags=["voice"],
)
DbSession = Annotated[Session, Depends(get_db)]

MAX_AUDIO_BYTES = 15 * 1024 * 1024
ALLOWED_AUDIO_PREFIXES = ("audio/", "video/webm", "application/ogg")


def _normalize_audio_mime(content_type: str | None, filename: str | None) -> str:
    raw = (content_type or "").split(";", 1)[0].strip().lower()
    if raw == "video/webm":
        return "audio/webm"
    if raw.startswith(ALLOWED_AUDIO_PREFIXES):
        return raw
    ext = (filename or "").rsplit(".", 1)[-1].lower()
    ext_map = {
        "webm": "audio/webm",
        "ogg": "audio/ogg",
        "wav": "audio/wav",
        "mp3": "audio/mpeg",
        "m4a": "audio/mp4",
        "mp4": "audio/mp4",
        "flac": "audio/flac",
    }
    return ext_map.get(ext, "")


@voice_router.post("/transcribe", response_model=VoiceTranscribeResponse)
async def transcribe_voice_audio(
    request: Request,
    user: CurrentUser,
    db: DbSession,
    audio: Annotated[UploadFile, File()],
    model: Annotated[str, Form()] = "",
    language: Annotated[str, Form()] = "en-US",
) -> VoiceTranscribeResponse:
    rate_limiter.check(f"voice:{user.id}:{request.client.host if request.client else 'local'}", limit=30)

    audio_bytes = await audio.read()
    if not audio_bytes:
        raise AppError(
            code="EMPTY_AUDIO",
            message="Recorded audio clip is empty. Check your microphone input and try again.",
            status_code=400,
        )
    if len(audio_bytes) > MAX_AUDIO_BYTES:
        raise AppError(
            code="AUDIO_TOO_LARGE",
            message="Recorded audio clip exceeds the 15 MB limit.",
            status_code=413,
        )

    mime_type = _normalize_audio_mime(audio.content_type, audio.filename)
    if not mime_type:
        raise AppError(
            code="UNSUPPORTED_AUDIO_TYPE",
            message="Unsupported audio format. Record WebM, OGG, WAV, MP3, MP4, or FLAC audio.",
            status_code=400,
        )

    provider, _, provider_service = _build_chat_dependencies(db, user)
    if isinstance(provider, GeminiChatProvider):
        resolved_model = provider_service.resolve_model(model)
    else:
        resolved_model = model.strip() or "gemini-2.5-flash"

    transcript = provider.transcribe_audio(
        audio_bytes=audio_bytes,
        mime_type=mime_type,
        model=resolved_model,
        language=language.strip() or "en-US",
    )
    return VoiceTranscribeResponse(text=transcript, model=resolved_model)


@voice_router.post("/tts")
def synthesize_voice_tts(
    request: Request,
    payload: VoiceTtsRequest,
    user: CurrentUser,
    db: DbSession,
) -> Response:
    rate_limiter.check(f"voice:{user.id}:{request.client.host if request.client else 'local'}", limit=30)

    cleaned_text = payload.text.strip()
    if not cleaned_text:
        raise AppError(
            code="EMPTY_TTS_TEXT",
            message="Response text cannot be empty for speech synthesis.",
            status_code=400,
        )

    provider, _, provider_service = _build_chat_dependencies(db, user)
    if isinstance(provider, GeminiChatProvider):
        resolved_model = provider_service.resolve_tts_model(payload.model.strip())
    else:
        resolved_model = payload.model.strip() or "gemini-3.8-flash-tts"

    audio_bytes, media_type = provider.synthesize_speech(
        text=cleaned_text,
        model=resolved_model,
        voice=payload.voice,
    )
    return Response(
        content=audio_bytes,
        media_type=media_type,
        headers={"X-Voice-Model": resolved_model},
    )
