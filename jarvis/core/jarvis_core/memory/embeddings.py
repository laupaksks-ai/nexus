"""Embeddings locales para la búsqueda semántica de la memoria.

Usa ``fastembed`` (ONNX, sin GPU) con un modelo multilingüe pequeño (384 dimensiones,
~220 MB). Es opcional: si no está instalado o el modelo no se puede descargar, la
memoria sigue funcionando con búsqueda por texto completo (FTS5) y lo informa.

El modelo se carga al primer uso y se libera tras un período sin uso para no ocupar
memoria en segundo plano.
"""

from __future__ import annotations

import logging
import math
import threading
import time
from array import array
from typing import Protocol

log = logging.getLogger(__name__)

MODEL_NAME = "sentence-transformers/paraphrase-multilingual-MiniLM-L12-v2"
IDLE_UNLOAD_S = 600


class Embedder(Protocol):
    name: str

    def embed(self, texts: list[str]) -> list[list[float]]: ...


def to_blob(vector: list[float]) -> bytes:
    return array("f", vector).tobytes()


def from_blob(blob: bytes) -> list[float]:
    values = array("f")
    values.frombytes(blob)
    return values.tolist()


def cosine(a: list[float], b: list[float]) -> float:
    dot = sum(x * y for x, y in zip(a, b))
    na = math.sqrt(sum(x * x for x in a))
    nb = math.sqrt(sum(y * y for y in b))
    return dot / (na * nb) if na and nb else 0.0


class FastEmbedEmbedder:
    name = MODEL_NAME

    def __init__(self, cache_dir: str | None = None) -> None:
        self._cache_dir = cache_dir
        self._model = None
        self._lock = threading.Lock()
        self._last_used = 0.0
        self.error: str | None = None

    @staticmethod
    def installed() -> bool:
        try:
            import fastembed  # noqa: F401
        except ImportError:
            return False
        return True

    def _load(self):
        if self._model is None:
            from fastembed import TextEmbedding

            try:
                # Ya descargado: se carga sin consultar internet.
                self._model = TextEmbedding(MODEL_NAME, cache_dir=self._cache_dir, local_files_only=True)
            except Exception:  # noqa: BLE001 — no está en caché: se descarga una vez
                self._model = TextEmbedding(MODEL_NAME, cache_dir=self._cache_dir)
        return self._model

    def embed(self, texts: list[str]) -> list[list[float]]:
        with self._lock:
            model = self._load()
            self._last_used = time.monotonic()
            return [list(map(float, v)) for v in model.embed(texts)]

    def maybe_unload(self) -> bool:
        with self._lock:
            if self._model is not None and time.monotonic() - self._last_used >= IDLE_UNLOAD_S:
                self._model = None
                return True
        return False


def default_embedder(cache_dir: str | None) -> FastEmbedEmbedder | None:
    return FastEmbedEmbedder(cache_dir) if FastEmbedEmbedder.installed() else None
