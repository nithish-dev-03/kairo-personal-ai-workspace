import base64
import io
import logging
import re
import wave
from collections.abc import Iterator

from google import genai
from google.genai import types
from langchain_google_genai import ChatGoogleGenerativeAI

from kairo_api.ai.providers.base import GeneratedMessage, StreamChunk
from kairo_api.config import get_settings
from kairo_api.errors import AppError

logger = logging.getLogger("kairo_api.ai.gemini")


def unpack_content(content: object) -> str:
    """
    Extract plain text from LangChain/Gemini message content.

    Gemini models may return either a plain string or a list of structured
    blocks such as [{'type': 'text', 'text': '...', 'extras': {...}}].
    """
    if content is None:
        return ""

    if isinstance(content, str):
        return content

    if isinstance(content, dict):
        if content.get("type", "text") == "text" and isinstance(content.get("text"), str):
            return content["text"]
        return ""

    if isinstance(content, list):
        parts: list[str] = []
        for item in content:
            if isinstance(item, str):
                parts.append(item)
            elif isinstance(item, dict):
                block_type = item.get("type", "text")
                text = item.get("text")
                if block_type == "text" and isinstance(text, str):
                    parts.append(text)
        return "".join(parts)

    return str(content)


def _markdown_to_speech_text(text: str) -> str:
    """Convert Markdown formatting into clean spoken prose for TTS synthesis."""
    cleaned = re.sub(r"```[\s\S]*?```", " code snippet omitted. ", text)
    cleaned = re.sub(r"!\[([^\]]*)\]\([^)]+\)", r"\1", cleaned)
    cleaned = re.sub(r"\[([^\]]+)\]\([^)]+\)", r"\1", cleaned)
    cleaned = re.sub(r"^\s{0,3}#{1,6}\s+", "", cleaned, flags=re.MULTILINE)
    cleaned = re.sub(r"^\s*[-*•+]\s+", "", cleaned, flags=re.MULTILINE)
    cleaned = re.sub(r"[*_`~>|]", "", cleaned)
    cleaned = re.sub(r"\n{2,}", "\n", cleaned)
    return cleaned.strip()


def _ensure_wav_bytes(audio_bytes: bytes, mime_type: str) -> bytes:
    """Wrap raw PCM L16 audio bytes in a standard RIFF WAV header when needed."""
    if audio_bytes[:4] == b"RIFF":
        return audio_bytes
    rate_match = re.search(r"rate=(\d+)", mime_type)
    sample_rate = int(rate_match.group(1)) if rate_match else 24000
    buf = io.BytesIO()
    with wave.open(buf, "wb") as wav:
        wav.setnchannels(1)
        wav.setsampwidth(2)
        wav.setframerate(sample_rate)
        wav.writeframes(audio_bytes)
    return buf.getvalue()


def _map_provider_exception(exc: Exception) -> AppError:
    text = str(exc).lower()
    if "api_key" in text or "api key" in text or "401" in text or "403" in text or "permission" in text:
        return AppError(
            code="INVALID_PROVIDER_KEY",
            message="Google rejected the configured Gemini API key",
            status_code=400,
        )
    if "timeout" in text or "timed out" in text or "deadline" in text:
        return AppError(
            code="GEMINI_TIMEOUT",
            message="Gemini request timed out. Please try again.",
            status_code=504,
        )
    if "429" in text or "quota" in text or "rate" in text:
        return AppError(
            code="GEMINI_RATE_LIMITED",
            message="Gemini rate limit or quota reached. Please wait and retry.",
            status_code=429,
        )
    return AppError(
        code="GEMINI_UPSTREAM_ERROR",
        message="Unable to generate a response from Gemini right now",
        status_code=502,
    )


class GeminiChatProvider:
    def __init__(self, api_key: str):
        if not api_key:
            raise AppError(
                code="PROVIDER_NOT_CONFIGURED",
                message="Gemini API key is not configured",
                status_code=400,
            )
        self.api_key = api_key

    def _build_client(self, model: str) -> ChatGoogleGenerativeAI:
        settings = get_settings()
        return ChatGoogleGenerativeAI(
            model=model,
            google_api_key=self.api_key,
            temperature=0.2,
            timeout=settings.gemini_request_timeout_seconds,
            max_retries=0,
        )

    def stream(
        self,
        *,
        model: str,
        messages: list[dict[str, str]],
    ) -> Iterator[StreamChunk]:
        chat_model = self._build_client(model)
        try:
            for chunk in chat_model.stream(messages):
                delta = unpack_content(getattr(chunk, "content", None))
                usage = getattr(chunk, "usage_metadata", None) or {}
                input_tokens = int(usage.get("input_tokens", 0) or 0)
                output_tokens = int(usage.get("output_tokens", 0) or 0)
                if delta or input_tokens or output_tokens:
                    yield StreamChunk(
                        delta=delta,
                        model=model,
                        input_tokens=input_tokens,
                        output_tokens=output_tokens,
                    )
        except AppError:
            raise
        except Exception as exc:
            logger.warning("Gemini stream error", extra={"code": "GEMINI_STREAM_ERROR"})
            raise _map_provider_exception(exc) from exc

    def generate(
        self,
        *,
        model: str,
        messages: list[dict[str, str]],
    ) -> GeneratedMessage:
        parts: list[str] = []
        input_tokens = 0
        output_tokens = 0

        for chunk in self.stream(model=model, messages=messages):
            if chunk.delta:
                parts.append(chunk.delta)
            if chunk.input_tokens:
                input_tokens = chunk.input_tokens
            if chunk.output_tokens:
                output_tokens = chunk.output_tokens

        return GeneratedMessage(
            content="".join(parts),
            model=model,
            input_tokens=input_tokens,
            output_tokens=output_tokens,
        )

    def transcribe_audio(
        self,
        *,
        audio_bytes: bytes,
        mime_type: str,
        model: str,
        language: str = "en-US",
    ) -> str:
        if not audio_bytes:
            return ""
        settings = get_settings()
        timeout_ms = int(settings.gemini_request_timeout_seconds * 1000)
        client = genai.Client(
            api_key=self.api_key,
            http_options=types.HttpOptions(timeout=timeout_ms),
        )
        base_mime = mime_type.split(";", 1)[0].strip().lower() or "audio/webm"
        prompt = (
            f"Transcribe only clearly audible human speech in this audio (expected language: {language}). "
            "Output ONLY the exact spoken words as plain text with no commentary or timestamps. "
            "If the audio contains only silence, background noise, or no intelligible speech, output exactly [SILENCE]."
        )
        try:
            response = client.models.generate_content(
                model=model,
                contents=[
                    prompt,
                    types.Part.from_bytes(data=audio_bytes, mime_type=base_mime),
                ],
            )
        except AppError:
            raise
        except Exception as exc:
            logger.warning("Gemini audio transcription error", extra={"code": "GEMINI_AUDIO_ERROR"})
            raise _map_provider_exception(exc) from exc
        text = (response.text or "").strip()
        if not text or text.upper() == "[SILENCE]":
            return ""
        return text

    def synthesize_speech(
        self,
        *,
        text: str,
        model: str,
        voice: str = "Kore",
    ) -> tuple[bytes, str]:
        cleaned = _markdown_to_speech_text(text) or text.strip()
        if not cleaned:
            raise AppError(
                code="EMPTY_TTS_TEXT",
                message="Response text cannot be empty for speech synthesis.",
                status_code=400,
            )
        settings = get_settings()
        timeout_ms = max(90, int(settings.gemini_request_timeout_seconds)) * 1000
        client = genai.Client(
            api_key=self.api_key,
            http_options=types.HttpOptions(api_version="v1beta", timeout=timeout_ms),
        )
        try:
            interaction = client.interactions.create(
                model=model,
                input=[
                    {
                        "type": "user_input",
                        "content": [{"type": "text", "text": cleaned[:4000]}],
                    }
                ],
                response_format={"type": "audio"},
                generation_config={"speech_config": [{"voice": voice or "Kore"}]},
            )
            output_audio = getattr(interaction, "output_audio", None)
            raw_data = getattr(output_audio, "data", None) if output_audio else None
            if not raw_data:
                raise AppError(
                    code="TTS_NO_AUDIO",
                    message="Selected TTS model did not return audio. Choose a Gemini TTS model in Settings.",
                    status_code=400,
                )
            audio_bytes = base64.b64decode(raw_data)
            mime_type = str(getattr(output_audio, "mime_type", "") or "audio/wav")
            return _ensure_wav_bytes(audio_bytes, mime_type), "audio/wav"
        except AppError:
            raise
        except Exception as exc:
            logger.warning("Gemini TTS synthesis error", extra={"code": "GEMINI_TTS_ERROR"})
            msg = str(exc).lower()
            if "not found" in msg or "unsupported" in msg or "invalid_argument" in msg or "400" in msg:
                raise AppError(
                    code="UNSUPPORTED_TTS_MODEL",
                    message="Selected model does not support Text-to-Speech. Select a Gemini TTS model (e.g. gemini-3.8-flash-tts) in Settings.",
                    status_code=400,
                ) from exc
            raise _map_provider_exception(exc) from exc
