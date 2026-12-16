from __future__ import annotations

import io
import os
import wave
from pathlib import Path
from types import SimpleNamespace

import numpy as np
import pytest

from jarvis_core.voice.stt import STTError, Transcriber, decode_audio

from .conftest import TOKEN  # noqa: F401  (make_client usa el token de prueba)


def pcm(seconds: float, rate: int = 16000, freq: float = 220.0) -> bytes:
    t = np.arange(int(seconds * rate)) / rate
    return (np.sin(2 * np.pi * freq * t) * 8000).astype("<i2").tobytes()


def wav(data: bytes, rate: int, channels: int = 1) -> bytes:
    buf = io.BytesIO()
    with wave.open(buf, "wb") as w:
        w.setnchannels(channels)
        w.setsampwidth(2)
        w.setframerate(rate)
        w.writeframes(data)
    return buf.getvalue()


class FakeModel:
    def __init__(self, text: str) -> None:
        self.text = text
        self.calls: list[dict] = []

    def transcribe(self, audio, **kw):
        self.calls.append({"samples": len(audio), **kw})
        return iter([SimpleNamespace(text=f" {self.text} ")]), SimpleNamespace(language=kw["language"])


def test_decode_audio():
    assert len(decode_audio(pcm(1.0))) == 16000
    assert len(decode_audio(wav(pcm(1.0, 44100), 44100))) == 16000  # se remuestrea
    stereo = np.repeat(np.frombuffer(pcm(0.5, 16000), "<i2"), 2).tobytes()
    assert len(decode_audio(wav(stereo, 16000, channels=2))) == 8000
    for bad, msg in ((pcm(0.1), "corto"), (pcm(61), "largo"), (b"\x00\x01\x02", "impar"),
                     (b"RIFF0000WAVEjunk", "WAV")):
        with pytest.raises(STTError, match=msg):
            decode_audio(bad)


def test_transcriber_prompt_echo_and_unload(tmp_path, monkeypatch):
    model = FakeModel("JARVIS, abrí la calculadora")
    loads: list[str] = []
    t = Transcriber(tmp_path, loader=lambda size: loads.append(size) or model)
    out = t.transcribe(pcm(1.0), model="base", wake_word="jarvis")
    assert out["text"] == "JARVIS, abrí la calculadora" and out["duration_s"] == 1.0 and out["model"] == "base"
    call = model.calls[0]
    assert call["vad_filter"] is True and call["initial_prompt"] == "JARVIS, asistente." and call["language"] == "es"
    model.text = "Jarvis, asistente."  # Whisper repite la pista cuando no hay voz
    assert t.transcribe(pcm(1.0), model="base", wake_word="jarvis")["text"] == ""
    t.transcribe(pcm(1.0), model="base")
    assert loads == ["base"]  # el modelo se reutiliza
    assert t.status()["downloaded"] == []
    snap = tmp_path / "whisper" / "models--Systran--faster-whisper-small" / "snapshots" / "abc"
    snap.mkdir(parents=True)
    (snap / "model.bin").write_bytes(b"x")
    assert t.status()["downloaded"] == ["small"]
    assert t.status()["loaded"] == "base"
    monkeypatch.setattr("jarvis_core.voice.stt.IDLE_UNLOAD_S", 0)
    assert t.maybe_unload() and t.status()["loaded"] is None
    with pytest.raises(STTError):
        t.transcribe(pcm(1.0), model="enorme")


def test_voice_endpoints(make_client):
    client = make_client()
    stt = client.app.state.services.stt
    model = FakeModel("JARVIS, ¿qué hora es?")
    stt._loader = lambda size: model
    client.put("/api/settings", json={"voice": {"stt_model": "tiny", "mode": "wake"}})
    status = client.get("/api/voice/status").json()
    assert status["available"] and status["model"] == "tiny" and status["mode"] == "wake"
    r = client.post("/api/voice/transcribe?rate=16000", content=pcm(1.2),
                    headers={"Content-Type": "application/octet-stream"})
    assert r.status_code == 200 and r.json()["text"] == "JARVIS, ¿qué hora es?" and r.json()["model"] == "tiny"
    assert client.post("/api/voice/transcribe", content=pcm(0.05)).status_code == 422
    assert client.post("/api/voice/transcribe", content=b"\x00" * (5 * 1024 * 1024)).status_code == 413

    def broken(size):
        from jarvis_core.voice.stt import STTError as E
        raise E("sin modelo", unavailable=True)

    stt._loader, stt._model = broken, None
    assert client.post("/api/voice/transcribe", content=pcm(1.0)).status_code == 503
    # Ni el audio ni el texto quedan en la auditoría.
    assert "qué hora" not in client.get("/api/audit?limit=50").text


WHISPER_DIR = os.environ.get("JARVIS_TEST_WHISPER_DIR")


@pytest.mark.skipif(not WHISPER_DIR or not Path(WHISPER_DIR).is_dir(), reason="modelo Whisper no descargado")
def test_real_whisper_ignores_silence_and_noise():
    t = Transcriber(Path(WHISPER_DIR).parent)
    silence = np.zeros(32000, "<i2").tobytes()
    noise = (np.random.default_rng(1).normal(0, 600, 32000)).astype("<i2").tobytes()
    assert t.transcribe(silence, model="base", wake_word="jarvis")["text"] == ""
    assert t.transcribe(noise, model="base", wake_word="jarvis")["text"] == ""
