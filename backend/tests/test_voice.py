import io
import wave

from fastapi.testclient import TestClient

from tests.conftest import auth_headers, register_and_login


def _tiny_wav_bytes() -> bytes:
    buf = io.BytesIO()
    with wave.open(buf, "wb") as wav:
        wav.setnchannels(1)
        wav.setsampwidth(2)
        wav.setframerate(16000)
        wav.writeframes(b"\x00\x00" * 1600)
    return buf.getvalue()


def test_voice_transcribe_endpoint_validates_and_transcribes(client: TestClient) -> None:
    alice = register_and_login(client, email="alice-voice@example.com")

    empty_res = client.post(
        "/api/v1/voice/transcribe",
        headers=auth_headers(alice["access_token"]),
        files={"audio": ("empty.webm", b"", "audio/webm")},
    )
    assert empty_res.status_code == 400
    assert empty_res.json()["error"]["code"] == "EMPTY_AUDIO"

    bad_type_res = client.post(
        "/api/v1/voice/transcribe",
        headers=auth_headers(alice["access_token"]),
        files={"audio": ("notes.txt", b"not-audio", "text/plain")},
    )
    assert bad_type_res.status_code == 400
    assert bad_type_res.json()["error"]["code"] == "UNSUPPORTED_AUDIO_TYPE"

    ok_res = client.post(
        "/api/v1/voice/transcribe",
        headers=auth_headers(alice["access_token"]),
        data={"model": "gemini-2.5-flash", "language": "en-US"},
        files={"audio": ("clip.wav", _tiny_wav_bytes(), "audio/wav")},
    )
    assert ok_res.status_code == 200
    body = ok_res.json()
    assert body["model"] == "gemini-2.5-flash"
    assert "audio/wav" in body["text"]


def test_voice_tts_endpoint_returns_wav_audio(client: TestClient) -> None:
    alice = register_and_login(client, email="alice-tts@example.com")

    empty_res = client.post(
        "/api/v1/voice/tts",
        headers=auth_headers(alice["access_token"]),
        json={"text": "   ", "model": "gemini-3.8-flash-tts"},
    )
    assert empty_res.status_code == 400
    assert empty_res.json()["error"]["code"] == "EMPTY_TTS_TEXT"

    tts_res = client.post(
        "/api/v1/voice/tts",
        headers=auth_headers(alice["access_token"]),
        json={"text": "Hello from Kairo assistant.", "model": "gemini-3.8-flash-tts"},
    )
    assert tts_res.status_code == 200
    assert tts_res.headers["content-type"].startswith("audio/wav")
    assert tts_res.headers["x-voice-model"] == "gemini-3.8-flash-tts"
    assert tts_res.content[:4] == b"RIFF"


def test_list_tts_voices_supports_filtering(client: TestClient) -> None:
    alice = register_and_login(client, email="alice-voices@example.com")

    all_res = client.get(
        "/api/v1/voice/voices",
        headers=auth_headers(alice["access_token"]),
    )
    assert all_res.status_code == 200
    voices = all_res.json()["voices"]
    assert len(voices) >= 4
    assert any(voice["id"] == "aoede" for voice in voices)

    filtered_res = client.get(
        "/api/v1/voice/voices?search=aoede",
        headers=auth_headers(alice["access_token"]),
    )
    assert filtered_res.status_code == 200
    assert [v["id"] for v in filtered_res.json()["voices"]] == ["aoede"]

    empty_lang_res = client.get(
        "/api/v1/voice/voices?language_code=es-ES",
        headers=auth_headers(alice["access_token"]),
    )
    assert empty_lang_res.status_code == 200
    assert empty_lang_res.json()["voices"] == []

    tts_res = client.post(
        "/api/v1/voice/tts",
        headers=auth_headers(alice["access_token"]),
        json={"text": "Testing Aoede voice.", "model": "gemini-3.8-flash-tts", "voice": "aoede"},
    )
    assert tts_res.status_code == 200
    assert tts_res.content[:4] == b"RIFF"

