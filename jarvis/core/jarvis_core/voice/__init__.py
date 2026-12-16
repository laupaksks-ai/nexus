"""Voz: reconocimiento local (faster-whisper). La síntesis y el micrófono viven en la interfaz."""

from .stt import STTError, Transcriber, decode_audio

__all__ = ["STTError", "Transcriber", "decode_audio"]
