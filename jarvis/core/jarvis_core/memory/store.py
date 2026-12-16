"""Memoria permanente de JARVIS (SQLite).

* **Recuerdos** (`memories`): datos personales, preferencias, proyectos, negocio,
  notas de conversaciones y datos temporales (con vencimiento).
* **Proyectos** (`projects`) y **tareas pendientes** (`tasks`).

Búsqueda híbrida: texto completo (FTS5, insensible a tildes) + similitud semántica
(embeddings locales, opcional), combinadas con *Reciprocal Rank Fusion*. Si los
embeddings no están disponibles, la búsqueda sigue funcionando sólo con FTS5.

Nada que parezca una contraseña, clave o tarjeta se guarda (ver
:mod:`jarvis_core.security.secrets_guard`). El historial de acciones vive en la
auditoría y las conversaciones en su propia tabla.
"""

from __future__ import annotations

import logging
import re
import threading
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta
from typing import Any

from ..security.secrets_guard import ensure_no_secret
from ..storage.db import Database, utcnow
from .embeddings import Embedder, cosine, from_blob, to_blob

log = logging.getLogger(__name__)

CATEGORIES: dict[str, str] = {
    "personal": "Información personal",
    "preference": "Preferencias",
    "project": "Proyectos",
    "business": "Negocio",
    "conversation": "Conversaciones y decisiones",
    "temporary": "Datos temporales",
}
PROJECT_STATUS = ("active", "paused", "done")
MAX_CONTENT = 2000
RRF_K = 60
# Similitud coseno mínima (modelo multilingüe MiniLM, medido con frases en español:
# pares relacionados 0.44–0.70, no relacionados hasta ~0.42).
SEMANTIC_MIN = 0.35  # búsquedas explícitas: Claude o el usuario evalúan los resultados
AUTO_RECALL_MIN = 0.5  # contexto automático de cada mensaje: sólo coincidencias claras

_WORD = re.compile(r"\w+", re.UNICODE)
_STOPWORDS = set(
    "a al algo como con de del el ella ellos en es esa ese eso esta este esto la las le les lo los mas me mi mis "
    "muy no nos o para pero por que qué se si sin su sus te tu tus un una uno unos y ya yo vos sos the and of to "
    "in is it for on my me you your what que cual cuál cuando cuándo donde dónde quien quién hay ser estar hace "
    "jarvis hola gracias porfa favor decime dime".split()
)


class MemoryValidationError(ValueError):
    """Error de validación de la memoria (mensaje apto para el usuario)."""


@dataclass
class SearchHit:
    memory: dict[str, Any]
    score: float
    semantic: float | None


def _now() -> datetime:
    return datetime.now(UTC)


def _row(r: Any) -> dict[str, Any]:
    d = dict(r)
    d.pop("embedding", None)
    d["tags"] = [t for t in (d.get("tags") or "").split(",") if t]
    return d


def _clean_tags(tags: list[str] | str | None) -> str:
    if tags is None:
        return ""
    items = tags.split(",") if isinstance(tags, str) else tags
    out: list[str] = []
    for t in items:
        t = " ".join(str(t).strip().lower().split())[:40]
        if t and t not in out:
            out.append(t)
    return ",".join(out[:12])


def fts_query(text: str) -> str | None:
    """Convierte texto libre en una consulta FTS5 segura (términos entre comillas, OR)."""
    words = []
    for w in _WORD.findall(text.lower()):
        if len(w) < 3 or w in _STOPWORDS or w.isdigit() and len(w) < 4:
            continue
        if w not in words:
            words.append(w)
    if not words:
        return None
    # prefijo para cubrir plurales y conjugaciones simples ("proyecto" -> "proyectos")
    return " OR ".join(f'"{w}"*' if len(w) >= 5 else f'"{w}"' for w in words[:16])


class MemoryStore:
    def __init__(self, db: Database, embedder: Embedder | None = None) -> None:
        self.db = db
        self.embedder = embedder
        self._embed_lock = threading.Lock()
        self.embedder_error: str | None = None

    # ------------------------------------------------------------------ embeddings

    def semantic_available(self) -> bool:
        return self.embedder is not None and self.embedder_error is None

    def _embed(self, texts: list[str]) -> list[list[float]] | None:
        if not self.semantic_available():
            return None
        try:
            assert self.embedder is not None
            return self.embedder.embed(texts)
        except Exception as exc:  # sin red para descargar el modelo, etc.
            self.embedder_error = f"{type(exc).__name__}: {exc}"[:300]
            log.warning("Búsqueda semántica desactivada: %s", self.embedder_error)
            return None

    def embed_missing(self, batch: int = 32) -> int:
        """Calcula los embeddings que falten (recuerdos guardados sin el modelo)."""
        done = 0
        with self._embed_lock:
            while self.semantic_available():
                rows = self.db.query(
                    "SELECT id, content, tags FROM memories WHERE embedding IS NULL ORDER BY id LIMIT ?", (batch,)
                )
                if not rows:
                    break
                vectors = self._embed([_embed_text(r["content"], r["tags"]) for r in rows])
                if vectors is None:
                    break
                for r, v in zip(rows, vectors):
                    self.db.execute("UPDATE memories SET embedding = ? WHERE id = ?", (to_blob(v), r["id"]))
                done += len(rows)
        return done

    def status(self) -> dict[str, Any]:
        total = self.db.query("SELECT COUNT(*) AS n, COUNT(embedding) AS e FROM memories")[0]
        return {
            "memories": total["n"],
            "embedded": total["e"],
            "semantic": self.semantic_available(),
            "semantic_model": getattr(self.embedder, "name", None),
            "semantic_error": self.embedder_error
            or (None if self.embedder else "fastembed no está instalado: búsqueda sólo por texto"),
        }

    # ------------------------------------------------------------------ recuerdos

    def purge_expired(self) -> int:
        return self.db.execute(
            "DELETE FROM memories WHERE expires_at IS NOT NULL AND expires_at <= ?", (utcnow(),)
        ).rowcount

    def add(
        self,
        content: str,
        category: str,
        *,
        tags: list[str] | str | None = None,
        importance: int = 3,
        source: str = "user",
        project: str | int | None = None,
        expires_in_days: float | None = None,
    ) -> dict[str, Any]:
        content = self._check_content(content)
        self._check_category(category)
        self._check_importance(importance)
        tags_s = _clean_tags(tags)
        ensure_no_secret(content, tags_s)
        project_id = self._project_id(project)
        expires_at = None
        if category == "temporary" and expires_in_days is None:
            expires_in_days = 7
        if expires_in_days is not None:
            if not 0 < expires_in_days <= 3650:
                raise MemoryValidationError("expires_in_days debe estar entre 0 y 3650")
            expires_at = (_now() + timedelta(days=expires_in_days)).isoformat(timespec="milliseconds")

        dup = self.db.query(
            "SELECT * FROM memories WHERE category = ? AND lower(content) = lower(?)", (category, content)
        )
        if dup:
            return {**_row(dup[0]), "duplicate": True}

        vec = self._embed([_embed_text(content, tags_s)])
        now = utcnow()
        cur = self.db.execute(
            "INSERT INTO memories (category, content, tags, importance, source, project_id, embedding,"
            " expires_at, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
            (category, content, tags_s, importance, source[:30], project_id,
             to_blob(vec[0]) if vec else None, expires_at, now, now),
        )
        return self.get(int(cur.lastrowid)) or {}

    def get(self, memory_id: int) -> dict[str, Any] | None:
        rows = self.db.query(
            "SELECT m.*, p.name AS project FROM memories m LEFT JOIN projects p ON p.id = m.project_id"
            " WHERE m.id = ?", (memory_id,)
        )
        return _row(rows[0]) if rows else None

    def update(self, memory_id: int, **changes: Any) -> dict[str, Any]:
        current = self.get(memory_id)
        if current is None:
            raise MemoryValidationError(f"No existe el recuerdo #{memory_id}")
        sets: dict[str, Any] = {}
        if changes.get("content") is not None:
            sets["content"] = self._check_content(changes["content"])
        if changes.get("category") is not None:
            self._check_category(changes["category"])
            sets["category"] = changes["category"]
        if changes.get("tags") is not None:
            sets["tags"] = _clean_tags(changes["tags"])
        if changes.get("importance") is not None:
            self._check_importance(changes["importance"])
            sets["importance"] = changes["importance"]
        if "project" in changes:
            sets["project_id"] = self._project_id(changes["project"])
        ensure_no_secret(sets.get("content"), sets.get("tags"))
        if not sets:
            return current
        if "content" in sets or "tags" in sets:
            content = sets.get("content", current["content"])
            tags = sets.get("tags", ",".join(current["tags"]))
            vec = self._embed([_embed_text(content, tags)])
            sets["embedding"] = to_blob(vec[0]) if vec else None
        sets["updated_at"] = utcnow()
        cols = ", ".join(f"{k} = ?" for k in sets)
        self.db.execute(f"UPDATE memories SET {cols} WHERE id = ?", (*sets.values(), memory_id))
        return self.get(memory_id) or {}

    def delete(self, memory_id: int) -> bool:
        return self.db.execute("DELETE FROM memories WHERE id = ?", (memory_id,)).rowcount > 0

    def list(
        self, *, category: str | None = None, project: str | None = None, limit: int = 200, offset: int = 0
    ) -> list[dict[str, Any]]:
        self.purge_expired()
        where, params = ["1=1"], []
        if category:
            self._check_category(category)
            where.append("m.category = ?")
            params.append(category)
        if project:
            where.append("p.name = ? COLLATE NOCASE")
            params.append(project)
        rows = self.db.query(
            "SELECT m.*, p.name AS project FROM memories m LEFT JOIN projects p ON p.id = m.project_id"
            f" WHERE {' AND '.join(where)} ORDER BY m.updated_at DESC LIMIT ? OFFSET ?",
            (*params, max(1, min(limit, 1000)), max(0, offset)),
        )
        return [_row(r) for r in rows]

    def counts(self) -> dict[str, int]:
        rows = self.db.query("SELECT category, COUNT(*) AS n FROM memories GROUP BY category")
        return {r["category"]: r["n"] for r in rows}

    def search(
        self,
        query: str,
        *,
        limit: int = 8,
        category: str | None = None,
        semantic_min: float = SEMANTIC_MIN,
        touch: bool = True,
    ) -> list[SearchHit]:
        """Búsqueda híbrida. Devuelve sólo resultados con coincidencia real (texto o semántica)."""
        self.purge_expired()
        if category:
            self._check_category(category)
        ranked: dict[int, float] = {}
        semantic: dict[int, float] = {}

        fq = fts_query(query)
        if fq:
            sql = (
                "SELECT m.id FROM memories_fts f JOIN memories m ON m.id = f.rowid"
                " WHERE memories_fts MATCH ?" + (" AND m.category = ?" if category else "")
                + " ORDER BY bm25(memories_fts) LIMIT 50"
            )
            try:
                rows = self.db.query(sql, (fq, category) if category else (fq,))
            except Exception:  # consulta FTS rara: se ignora esa vía
                rows = []
            for rank, r in enumerate(rows):
                ranked[r["id"]] = ranked.get(r["id"], 0.0) + 1.0 / (RRF_K + rank + 1)

        if self.semantic_available() and query.strip():
            qv = self._embed([query.strip()[:1000]])
            if qv:
                rows = self.db.query(
                    "SELECT id, embedding FROM memories WHERE embedding IS NOT NULL"
                    + (" AND category = ?" if category else ""),
                    (category,) if category else (),
                )
                scored = sorted(
                    ((cosine(qv[0], from_blob(r["embedding"])), r["id"]) for r in rows), reverse=True
                )
                for rank, (sim, mid) in enumerate(scored[:50]):
                    if sim < semantic_min:
                        break
                    semantic[mid] = sim
                    ranked[mid] = ranked.get(mid, 0.0) + 1.0 / (RRF_K + rank + 1)

        if not ranked:
            return []
        top = sorted(ranked.items(), key=lambda kv: kv[1], reverse=True)[:limit]
        hits = []
        for mid, score in top:
            m = self.get(mid)
            if m is not None:
                # desempate por importancia: un poco, sin desplazar coincidencias mejores
                hits.append(SearchHit(m, round(score + m["importance"] * 1e-4, 6), semantic.get(mid)))
        hits.sort(key=lambda h: h.score, reverse=True)
        if touch and hits:
            ids = [h.memory["id"] for h in hits]
            self.db.execute(
                f"UPDATE memories SET last_used_at = ? WHERE id IN ({','.join('?' * len(ids))})", (utcnow(), *ids)
            )
        return hits

    def core_profile(self, limit: int = 10) -> list[dict[str, Any]]:
        """Recuerdos de importancia máxima: se incluyen siempre en el contexto."""
        rows = self.db.query(
            "SELECT m.*, p.name AS project FROM memories m LEFT JOIN projects p ON p.id = m.project_id"
            " WHERE m.importance = 5 AND (m.expires_at IS NULL OR m.expires_at > ?)"
            " ORDER BY m.updated_at DESC LIMIT ?", (utcnow(), limit)
        )
        return [_row(r) for r in rows]

    # ------------------------------------------------------------------ proyectos

    def upsert_project(
        self, name: str, *, path: str | None = None, description: str | None = None, status: str | None = None
    ) -> dict[str, Any]:
        name = " ".join(str(name).split())
        if not 1 <= len(name) <= 80:
            raise MemoryValidationError("El nombre del proyecto debe tener entre 1 y 80 caracteres")
        if status is not None and status not in PROJECT_STATUS:
            raise MemoryValidationError(f"status debe ser uno de {PROJECT_STATUS}")
        if path is not None and len(path) > 400:
            raise MemoryValidationError("Ruta demasiado larga")
        if description is not None and len(description) > MAX_CONTENT:
            raise MemoryValidationError("Descripción demasiado larga")
        ensure_no_secret(name, description)
        now = utcnow()
        existing = self.db.query("SELECT * FROM projects WHERE name = ? COLLATE NOCASE", (name,))
        if existing:
            sets = {k: v for k, v in (("path", path), ("description", description), ("status", status)) if v is not None}
            if sets:
                sets["updated_at"] = now
                cols = ", ".join(f"{k} = ?" for k in sets)
                self.db.execute(f"UPDATE projects SET {cols} WHERE id = ?", (*sets.values(), existing[0]["id"]))
            return self.project(existing[0]["id"]) or {}
        cur = self.db.execute(
            "INSERT INTO projects (name, path, description, status, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)",
            (name, path, description or "", status or "active", now, now),
        )
        return self.project(int(cur.lastrowid)) or {}

    def project(self, project_id: int) -> dict[str, Any] | None:
        rows = self.db.query(
            "SELECT p.*, (SELECT COUNT(*) FROM tasks t WHERE t.project_id = p.id AND t.done = 0) AS open_tasks,"
            " (SELECT COUNT(*) FROM memories m WHERE m.project_id = p.id) AS memories"
            " FROM projects p WHERE p.id = ?", (project_id,)
        )
        return dict(rows[0]) if rows else None

    def projects(self, status: str | None = None) -> list[dict[str, Any]]:
        rows = self.db.query(
            "SELECT id FROM projects" + (" WHERE status = ?" if status else "") + " ORDER BY status, updated_at DESC",
            (status,) if status else (),
        )
        return [p for r in rows if (p := self.project(r["id"]))]

    def delete_project(self, project_id: int) -> bool:
        return self.db.execute("DELETE FROM projects WHERE id = ?", (project_id,)).rowcount > 0

    def _project_id(self, project: str | int | None) -> int | None:
        if project is None or project == "":
            return None
        if isinstance(project, int):
            if not self.db.query("SELECT 1 FROM projects WHERE id = ?", (project,)):
                raise MemoryValidationError(f"No existe el proyecto #{project}")
            return project
        rows = self.db.query("SELECT id FROM projects WHERE name = ? COLLATE NOCASE", (str(project).strip(),))
        if rows:
            return int(rows[0]["id"])
        return int(self.upsert_project(str(project))["id"])

    # ------------------------------------------------------------------ tareas

    def add_task(
        self, title: str, *, notes: str = "", due: str | None = None, priority: int = 2, project: str | int | None = None
    ) -> dict[str, Any]:
        title = " ".join(str(title).split())
        if not 1 <= len(title) <= 200:
            raise MemoryValidationError("El título de la tarea debe tener entre 1 y 200 caracteres")
        if priority not in (1, 2, 3):
            raise MemoryValidationError("priority debe ser 1 (alta), 2 (normal) o 3 (baja)")
        due = _check_due(due)
        ensure_no_secret(title, notes)
        cur = self.db.execute(
            "INSERT INTO tasks (title, notes, due, priority, project_id, created_at) VALUES (?, ?, ?, ?, ?, ?)",
            (title, notes[:MAX_CONTENT], due, priority, self._project_id(project), utcnow()),
        )
        return self.task(int(cur.lastrowid)) or {}

    def task(self, task_id: int) -> dict[str, Any] | None:
        rows = self.db.query(
            "SELECT t.*, p.name AS project FROM tasks t LEFT JOIN projects p ON p.id = t.project_id WHERE t.id = ?",
            (task_id,),
        )
        if not rows:
            return None
        d = dict(rows[0])
        d["done"] = bool(d["done"])
        return d

    def tasks(self, *, include_done: bool = False, project: str | None = None, limit: int = 200) -> list[dict[str, Any]]:
        where, params = ["1=1"], []
        if not include_done:
            where.append("t.done = 0")
        if project:
            where.append("p.name = ? COLLATE NOCASE")
            params.append(project)
        rows = self.db.query(
            "SELECT t.id FROM tasks t LEFT JOIN projects p ON p.id = t.project_id"
            f" WHERE {' AND '.join(where)}"
            " ORDER BY t.done, t.due IS NULL, t.due, t.priority, t.id LIMIT ?",
            (*params, max(1, min(limit, 1000))),
        )
        return [t for r in rows if (t := self.task(r["id"]))]

    def update_task(self, task_id: int, **changes: Any) -> dict[str, Any]:
        current = self.task(task_id)
        if current is None:
            raise MemoryValidationError(f"No existe la tarea #{task_id}")
        sets: dict[str, Any] = {}
        if changes.get("title") is not None:
            title = " ".join(str(changes["title"]).split())
            if not 1 <= len(title) <= 200:
                raise MemoryValidationError("El título de la tarea debe tener entre 1 y 200 caracteres")
            sets["title"] = title
        if changes.get("notes") is not None:
            sets["notes"] = str(changes["notes"])[:MAX_CONTENT]
        if "due" in changes:
            sets["due"] = _check_due(changes["due"])
            if sets["due"] != current.get("due"):
                sets["reminded_at"] = None  # nueva hora: vuelve a avisar
        if changes.get("priority") is not None:
            if changes["priority"] not in (1, 2, 3):
                raise MemoryValidationError("priority debe ser 1, 2 o 3")
            sets["priority"] = changes["priority"]
        if "project" in changes:
            sets["project_id"] = self._project_id(changes["project"])
        if changes.get("done") is not None:
            sets["done"] = int(bool(changes["done"]))
            sets["completed_at"] = utcnow() if changes["done"] else None
        ensure_no_secret(sets.get("title"), sets.get("notes"))
        if sets:
            cols = ", ".join(f"{k} = ?" for k in sets)
            self.db.execute(f"UPDATE tasks SET {cols} WHERE id = ?", (*sets.values(), task_id))
        return self.task(task_id) or {}

    def delete_task(self, task_id: int) -> bool:
        return self.db.execute("DELETE FROM tasks WHERE id = ?", (task_id,)).rowcount > 0

    # ------------------------------------------------------------------ validación

    @staticmethod
    def _check_content(content: Any) -> str:
        if not isinstance(content, str):
            raise MemoryValidationError("El contenido debe ser texto")
        content = content.strip()
        if not content:
            raise MemoryValidationError("El contenido está vacío")
        if len(content) > MAX_CONTENT:
            raise MemoryValidationError(f"El contenido supera {MAX_CONTENT} caracteres")
        return content

    @staticmethod
    def _check_category(category: Any) -> None:
        if category not in CATEGORIES:
            raise MemoryValidationError(f"Categoría inválida: {category!r}. Opciones: {', '.join(CATEGORIES)}")

    @staticmethod
    def _check_importance(importance: Any) -> None:
        if not isinstance(importance, int) or isinstance(importance, bool) or not 1 <= importance <= 5:
            raise MemoryValidationError("importance debe ser un entero de 1 a 5")


def _embed_text(content: str, tags: str) -> str:
    return f"{content} ({tags.replace(',', ', ')})" if tags else content


_DUE = re.compile(r"^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2}(:\d{2})?)?$")


def _check_due(due: Any) -> str | None:
    if due in (None, ""):
        return None
    if not isinstance(due, str) or not _DUE.match(due):
        raise MemoryValidationError("due debe tener formato AAAA-MM-DD o AAAA-MM-DDTHH:MM (hora local)")
    try:
        datetime.fromisoformat(due)
    except ValueError as exc:
        raise MemoryValidationError(f"Fecha inválida: {due}") from exc
    return due
