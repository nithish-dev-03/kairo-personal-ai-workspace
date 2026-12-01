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
