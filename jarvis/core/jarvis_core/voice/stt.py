"""Reconocimiento de voz local con faster-whisper.

* El audio nunca sale del equipo: se transcribe en la CPU con un modelo Whisper
  descargado una vez (``tiny`` / ``base`` / ``small`` / ``medium``).
* El modelo se carga al primer uso y se libera tras ``IDLE_UNLOAD_S`` sin usarse.
* Entrada: PCM 16 bits mono (``audio/L16``, 16 kHz por defecto) o un WAV.
* Se usa el VAD interno (Silero) para no "transcribir" ruido o silencio, y la palabra
  de activación como pista inicial; si el resultado es sólo eco de esa pista, se
  descarta (Whisper tiende a repetirla cuando no hay voz).
"""

from __future__ import annotations

import io
import logging
import re
import threading
import time
import unicodedata
import wave
from pathlib import Path
from typing import Any

log = logging.getLogger(__name__)

SAMPLE_RATE = 16_000
MAX_SECONDS = 60
MIN_SECONDS = 0.2
IDLE_UNLOAD_S = 300
MODELS = ("tiny", "base", "small", "medium")


class STTError(RuntimeError):
    def __init__(self, message: str, *, unavailable: bool = False) -> None:
        super().__init__(message)
        self.unavailable = unavailable


def _norm(text: str) -> str:
    text = unicodedata.normalize("NFKD", text.lower()).encode("ascii", "ignore").decode()
    return " ".join(re.sub(r"[^a-z0-9 ]+", " ", text).split())


def decode_audio(data: bytes, sample_rate: int = SAMPLE_RATE):
    """WAV o PCM16 mono → float32 a 16 kHz (numpy)."""
    import numpy as np

    if data[:4] == b"RIFF":
        try:
            with wave.open(io.BytesIO(data)) as w:
                if w.getsampwidth() != 2:
                    raise STTError("El WAV debe ser PCM de 16 bits")
                channels, sample_rate = w.getnchannels(), w.getframerate()
                pcm = np.frombuffer(w.readframes(w.getnframes()), dtype="<i2")
        except (wave.Error, EOFError) as exc:
            raise STTError(f"WAV inválido: {exc}") from exc
        if channels > 1:
            pcm = pcm.reshape(-1, channels).mean(axis=1)
    else:
        if len(data) % 2:
            raise STTError("PCM inválido: cantidad impar de bytes")
        pcm = np.frombuffer(data, dtype="<i2")
    if not 8_000 <= sample_rate <= 48_000:
        raise STTError("Frecuencia de muestreo no admitida (8–48 kHz)")
    audio = pcm.astype(np.float32) / 32768.0
    seconds = len(audio) / sample_rate
    if seconds < MIN_SECONDS:
        raise STTError("Audio demasiado corto")
    if seconds > MAX_SECONDS:
        raise STTError(f"Audio demasiado largo (máx. {MAX_SECONDS} s)")
    if sample_rate != SAMPLE_RATE:
        n = int(len(audio) * SAMPLE_RATE / sample_rate)
        audio = np.interp(np.linspace(0, len(audio) - 1, n), np.arange(len(audio)), audio).astype(np.float32)
    return audio


def available() -> tuple[bool, str | None]:
    try:
        import faster_whisper  # noqa: F401
    except Exception as exc:  # noqa: BLE001 — también fallos de librerías nativas
        return False, f"faster-whisper no está instalado ({exc})"
    return True, None


class Transcriber:
    def __init__(self, models_dir: Path | str, *, loader=None) -> None:
        self.models_dir = Path(models_dir)
        self._loader = loader  # pruebas: función (size) -> modelo con .transcribe()
        self._model: Any = None
        self._size: str | None = None
        self._lock = threading.Lock()
        self._last_used = 0.0

    def _load(self, size: str) -> Any:
        if size not in MODELS:
            raise STTError(f"Modelo desconocido: {size}")
        if self._model is not None and self._size == size:
            return self._model
        if self._loader is not None:
            model = self._loader(size)
        else:
            ok, why = available()
            if not ok:
                raise STTError(why or "Reconocimiento de voz no disponible", unavailable=True)
            from faster_whisper import WhisperModel

            log.info("Cargando Whisper %s (la primera vez se descarga)", size)
            try:
                # Ya descargado: se carga sin consultar internet.
                model = WhisperModel(size, device="cpu", compute_type="int8",
                                     download_root=str(self.models_dir / "whisper"),
                                     local_files_only=size in self.downloaded())
            except Exception as exc:  # noqa: BLE001 — red, disco, CPU sin AVX...
                raise STTError(f"No se pudo cargar el modelo de voz «{size}»: {exc}", unavailable=True) from exc
        self._model, self._size = model, size
        return model

    def transcribe(self, data: bytes, *, sample_rate: int = SAMPLE_RATE, model: str = "small", language: str = "es",
                   wake_word: str = "") -> dict[str, Any]:
        audio = decode_audio(data, sample_rate)
        prompt = f"{wake_word.strip().upper()}, asistente." if wake_word.strip() else None
        with self._lock:
            m = self._load(model)
            start = time.monotonic()
            segments, info = m.transcribe(audio, language=language, beam_size=1, vad_filter=True,
                                          initial_prompt=prompt, condition_on_previous_text=False)
            text = " ".join(s.text.strip() for s in segments).strip()
            self._last_used = time.monotonic()
        if prompt and _norm(text) == _norm(prompt):
            text = ""  # eco de la pista: no había voz
        return {"text": text, "language": getattr(info, "language", language), "model": model,
                "duration_s": round(len(audio) / SAMPLE_RATE, 2), "elapsed_s": round(time.monotonic() - start, 2)}

    def status(self) -> dict[str, Any]:
        ok, why = available() if self._loader is None else (True, None)
        return {"available": ok, "error": why, "loaded": self._size if self._model is not None else None,
                "downloaded": self.downloaded()}

    def downloaded(self) -> list[str]:
        """Modelos ya descargados (los demás se descargan la primera vez que se usan)."""
        root = self.models_dir / "whisper"
        return [m for m in MODELS if any(root.glob(f"models--*--faster-whisper-{m}/snapshots/*/model.bin"))]

    def maybe_unload(self) -> bool:
        with self._lock:
            if self._model is not None and time.monotonic() - self._last_used >= IDLE_UNLOAD_S:
                self._model, self._size = None, None
                return True
        return False
