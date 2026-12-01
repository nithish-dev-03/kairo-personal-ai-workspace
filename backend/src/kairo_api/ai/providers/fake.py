import io
import wave
from collections.abc import Iterator

from kairo_api.ai.providers.base import (
    ChatProvider,
    GeneratedMessage,
    StreamChunk,
)


class FakeChatProvider:
    """
    Deterministic provider used for development and tests.

    It does not call Gemini or any external API.
    """

    def _build_content(self, messages: list[dict[str, str]]) -> tuple[str, int]:
        last_user_message = next(
            (
                message["content"]
                for message in reversed(messages)
                if message.get("role") == "user"
            ),
            "",
        )

        content = (
            "This is a development response from Kairo. "
            f"You said: {last_user_message}"
        )
        return content, len(last_user_message.split())

    def stream(
        self,
        *,
        model: str,
        messages: list[dict[str, str]],
    ) -> Iterator[StreamChunk]:
        content, input_tokens = self._build_content(messages)
        words = content.split(" ")

        for index, word in enumerate(words):
            suffix = " " if index < len(words) - 1 else ""
            is_last = index == len(words) - 1
            yield StreamChunk(
                delta=f"{word}{suffix}",
                model=model,
                input_tokens=input_tokens if is_last else 0,
                output_tokens=len(words) if is_last else 0,
            )

    def generate(self, *, model: str, messages: list[dict[str, str]]) -> GeneratedMessage:
        content, input_tokens = self._build_content(messages)

        return GeneratedMessage(
            content=content,
            model=model,
            input_tokens=input_tokens,
            output_tokens=len(content.split()),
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
        return f"Simulated voice transcript ({len(audio_bytes)} bytes, {mime_type}, {language})."

    def synthesize_speech(
        self,
        *,
        text: str,
        model: str,
        voice: str = "Kore",
    ) -> tuple[bytes, str]:
        del text, model, voice
        buf = io.BytesIO()
        with wave.open(buf, "wb") as wav:
            wav.setnchannels(1)
            wav.setsampwidth(2)
            wav.setframerate(24000)
            wav.writeframes(b"\x00\x00" * 1200)
        return buf.getvalue(), "audio/wav"


def create_fake_provider() -> ChatProvider:
    return FakeChatProvider()
