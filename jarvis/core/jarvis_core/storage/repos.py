"""Repositorios sobre SQLite: conversaciones, auditoría, consumo y ajustes."""

from __future__ import annotations

import json
import uuid
from dataclasses import asdict, dataclass, field
from typing import Any

from .db import Database, utcnow

# ---------------------------------------------------------------- conversaciones


class ConversationRepo:
    def __init__(self, db: Database) -> None:
        self.db = db

    def create(self, title: str) -> str:
        conv_id = uuid.uuid4().hex
        now = utcnow()
        self.db.execute(
            "INSERT INTO conversations (id, title, created_at, updated_at) VALUES (?, ?, ?, ?)",
            (conv_id, _title(title), now, now),
        )
        return conv_id

    def exists(self, conv_id: str) -> bool:
        return bool(self.db.query("SELECT 1 FROM conversations WHERE id = ?", (conv_id,)))

    def add_message(
        self, conv_id: str, role: str, content: list[dict] | str, display_text: str | None
    ) -> int:
        now = utcnow()
        with self.db.transaction() as conn:
            cur = conn.execute(
                "INSERT INTO messages (conversation_id, role, content_json, display_text, created_at)"
                " VALUES (?, ?, ?, ?, ?)",
                (conv_id, role, json.dumps(content, ensure_ascii=False), display_text, now),
            )
            conn.execute("UPDATE conversations SET updated_at = ? WHERE id = ?", (now, conv_id))
            return int(cur.lastrowid)

    def history(self, conv_id: str) -> list[dict]:
        """Mensajes en formato de la API de Claude, en orden."""
        rows = self.db.query(
            "SELECT role, content_json FROM messages WHERE conversation_id = ? ORDER BY id", (conv_id,)
        )
        return [{"role": r["role"], "content": json.loads(r["content_json"])} for r in rows]

    def visible_messages(self, conv_id: str) -> list[dict]:
        rows = self.db.query(
            "SELECT id, role, display_text, created_at FROM messages"
            " WHERE conversation_id = ? AND display_text IS NOT NULL ORDER BY id",
            (conv_id,),
        )
        return [dict(r) for r in rows]

    def list(self, limit: int = 100) -> list[dict]:
        rows = self.db.query(
            "SELECT c.id, c.title, c.created_at, c.updated_at,"
            " (SELECT COUNT(*) FROM messages m WHERE m.conversation_id = c.id"
            "  AND m.display_text IS NOT NULL) AS message_count"
            " FROM conversations c ORDER BY c.updated_at DESC LIMIT ?",
            (limit,),
        )
        return [dict(r) for r in rows]

    def get(self, conv_id: str) -> dict | None:
        rows = self.db.query("SELECT id, title, created_at, updated_at FROM conversations WHERE id = ?", (conv_id,))
        return dict(rows[0]) if rows else None

    def delete(self, conv_id: str) -> bool:
        return self.db.execute("DELETE FROM conversations WHERE id = ?", (conv_id,)).rowcount > 0


def _title(text: str) -> str:
    text = " ".join(text.split())
    return (text[:60] + "…") if len(text) > 60 else (text or "Conversación")


# ---------------------------------------------------------------- auditoría


class AuditRepo:
    def __init__(self, db: Database) -> None:
        self.db = db

    def record(
        self,
        event: str,
        *,
        conversation_id: str | None = None,
        tool: str | None = None,
        agent: str | None = None,
        input: Any = None,
        decision: str | None = None,
        reason: str | None = None,
        ok: bool | None = None,
        result_summary: str | None = None,
    ) -> int:
        cur = self.db.execute(
            "INSERT INTO audit_log (created_at, conversation_id, event, tool, agent, input_json,"
            " decision, reason, ok, result_summary) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
            (
                utcnow(),
                conversation_id,
                event,
                tool,
                agent,
                None if input is None else json.dumps(input, ensure_ascii=False)[:4000],
                decision,
                reason,
                None if ok is None else int(ok),
                (result_summary or None) and result_summary[:1000],
            ),
        )
        return int(cur.lastrowid)

    def complete(self, entry_id: int, *, decision: str, ok: bool | None, result_summary: str | None) -> None:
        self.db.execute(
            "UPDATE audit_log SET decision = ?, ok = ?, result_summary = ? WHERE id = ?",
            (decision, None if ok is None else int(ok), (result_summary or None) and result_summary[:1000], entry_id),
        )

    def recent(self, limit: int = 100) -> list[dict]:
        rows = self.db.query("SELECT * FROM audit_log ORDER BY id DESC LIMIT ?", (max(1, min(limit, 1000)),))
        out = []
        for r in rows:
            d = dict(r)
            d["input"] = json.loads(d.pop("input_json")) if d.get("input_json") else None
            d["ok"] = None if d["ok"] is None else bool(d["ok"])
            out.append(d)
        return out


# ---------------------------------------------------------------- consumo


class UsageRepo:
    def __init__(self, db: Database) -> None:
        self.db = db

    def record(self, conversation_id: str | None, model: str, usage: dict[str, int]) -> None:
        self.db.execute(
            "INSERT INTO api_usage (created_at, conversation_id, model, input_tokens, output_tokens,"
            " cache_read_input_tokens, cache_creation_input_tokens) VALUES (?, ?, ?, ?, ?, ?, ?)",
            (
                utcnow(),
                conversation_id,
                model,
                usage.get("input_tokens", 0),
                usage.get("output_tokens", 0),
                usage.get("cache_read_input_tokens", 0),
                usage.get("cache_creation_input_tokens", 0),
            ),
        )

    def summary(self, days: int = 30) -> dict:
        cols = (
            "COUNT(*) AS requests, COALESCE(SUM(input_tokens),0) AS input_tokens,"
            " COALESCE(SUM(output_tokens),0) AS output_tokens,"
            " COALESCE(SUM(cache_read_input_tokens),0) AS cache_read_input_tokens,"
            " COALESCE(SUM(cache_creation_input_tokens),0) AS cache_creation_input_tokens"
        )
        since = f"-{int(days)} days"
        by_model = self.db.query(
            f"SELECT model, {cols} FROM api_usage WHERE created_at >= datetime('now', ?)"
            " GROUP BY model ORDER BY output_tokens DESC",
            (since,),
        )
        by_day = self.db.query(
            f"SELECT substr(created_at, 1, 10) AS day, {cols} FROM api_usage"
            " WHERE created_at >= datetime('now', ?) GROUP BY day ORDER BY day",
            (since,),
        )
        total = self.db.query(f"SELECT {cols} FROM api_usage WHERE created_at >= datetime('now', ?)", (since,))
        return {
            "days": days,
            "total": dict(total[0]),
            "by_model": [dict(r) for r in by_model],
            "by_day": [dict(r) for r in by_day],
        }


# ---------------------------------------------------------------- ajustes

EFFORT_LEVELS = ("low", "medium", "high", "xhigh", "max")


@dataclass
class RuntimeSettings:
    """Ajustes que la interfaz puede cambiar en caliente."""

    model: str = "claude-opus-5-5"
    effort: str = "medium"
    autonomy_level: int = 1
    agents_enabled: dict[str, bool] = field(default_factory=lambda: {"system": True})
    allowlist: list[str] = field(default_factory=list)  # herramientas 'action' sin confirmación en nivel 2
    blocklist: list[str] = field(default_factory=list)  # herramientas siempre bloqueadas
    user_name: str = ""
    language: str = "es"

    def validate(self) -> None:
        if not isinstance(self.model, str) or not self.model.startswith("claude-") or len(self.model) > 100:
            raise ValueError("model debe ser un identificador de modelo de Claude")
        if self.effort not in EFFORT_LEVELS:
            raise ValueError(f"effort debe ser uno de {EFFORT_LEVELS}")
        if self.autonomy_level not in (1, 2, 3):
            raise ValueError("autonomy_level debe ser 1, 2 o 3")
        if self.language not in ("es", "en"):
            raise ValueError("language debe ser 'es' o 'en'")
        if len(self.user_name) > 80:
            raise ValueError("user_name demasiado largo")
        for name in (*self.allowlist, *self.blocklist):
            if not isinstance(name, str) or not name.replace("_", "").isalnum():
                raise ValueError(f"nombre de herramienta inválido: {name!r}")
        if not all(isinstance(k, str) and isinstance(v, bool) for k, v in self.agents_enabled.items()):
            raise ValueError("agents_enabled debe ser un objeto {agente: bool}")

    def as_dict(self) -> dict:
        return asdict(self)


class SettingsRepo:
    KEY = "runtime"

    def __init__(self, db: Database) -> None:
        self.db = db

    def load(self) -> RuntimeSettings:
        rows = self.db.query("SELECT value FROM settings WHERE key = ?", (self.KEY,))
        defaults = RuntimeSettings()
        if not rows:
            return defaults
        stored = json.loads(rows[0]["value"])
        known = {k: v for k, v in stored.items() if k in defaults.as_dict()}
        merged = RuntimeSettings(**{**defaults.as_dict(), **known})
        try:
            merged.validate()
        except ValueError:
            return defaults
        return merged

    def update(self, patch: dict) -> RuntimeSettings:
        current = self.load().as_dict()
        unknown = set(patch) - set(current)
        if unknown:
            raise ValueError(f"ajustes desconocidos: {sorted(unknown)}")
        if "agents_enabled" in patch and isinstance(patch["agents_enabled"], dict):
            patch = {**patch, "agents_enabled": {**current["agents_enabled"], **patch["agents_enabled"]}}
        new = RuntimeSettings(**{**current, **patch})
        new.validate()
        self.db.execute(
            "INSERT INTO settings (key, value) VALUES (?, ?)"
            " ON CONFLICT(key) DO UPDATE SET value = excluded.value",
            (self.KEY, json.dumps(new.as_dict(), ensure_ascii=False)),
        )
        return new
