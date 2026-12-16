"""Repositorios sobre SQLite: conversaciones, auditoría, consumo y ajustes."""

from __future__ import annotations

import json
import re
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

DEFAULT_AGENTS = {
    "system": True,
    "memory": True,
    "productivity": True,
    "computer": True,
    "vision": True,
    "research": True,
    "developer": True,
    "business": False,  # módulo opcional
}

DEFAULT_VOICE = {
    "mode": "off",              # off | push | wake | continuous
    "sensitivity": 0.5,         # 0..1: más alto = detecta voz más baja
    "wake_word": "jarvis",
    "stt_model": "small",       # tiny | base | small | medium (faster-whisper)
    "tts_enabled": True,
    "tts_voice": "",            # nombre de voz del sistema; vacío = primera en español
    "tts_rate": 1.0,
    "tts_volume": 0.9,
    "speak_replies": "voice",   # voice (sólo si hablé) | always | never
    "barge_in": True,           # hablar interrumpe la respuesta hablada
}

DEFAULT_ALLOWLIST = ("remember", "update_memory", "save_project", "add_task", "update_task")

DEFAULT_VISION = {"max_width": 1568}

DEFAULT_BUSINESS = {"currency": "ARS", "low_stock_alerts": True}

VOICE_MODES = ("off", "push", "wake", "continuous")
STT_MODELS = ("tiny", "base", "small", "medium")
SPEAK_MODES = ("voice", "always", "never")
_NAME = re.compile(r"^[a-z0-9_]{1,64}$")


@dataclass
class RuntimeSettings:
    """Ajustes que la interfaz puede cambiar en caliente."""

    model: str = "claude-opus-5-5"
    effort: str = "medium"
    autonomy_level: int = 1
    agents_enabled: dict[str, bool] = field(default_factory=lambda: dict(DEFAULT_AGENTS))
    # herramientas 'action' sin confirmación en nivel 2 (por defecto: anotar en la memoria propia)
    allowlist: list[str] = field(default_factory=lambda: list(DEFAULT_ALLOWLIST))
    blocklist: list[str] = field(default_factory=list)  # herramientas siempre bloqueadas
    # herramientas que SIEMPRE piden permiso aunque sean de lectura (p. ej. capturas de pantalla)
    confirmlist: list[str] = field(default_factory=lambda: ["capture_screen", "capture_window"])
    allowed_roots: list[str] = field(default_factory=list)  # vacío = carpeta del usuario
    apps: dict[str, str] = field(default_factory=dict)  # alias -> ruta o comando
    commands: list[dict] = field(default_factory=list)  # comandos autorizados
    memory_auto_recall: bool = True
    user_name: str = ""
    language: str = "es"
    voice: dict = field(default_factory=lambda: dict(DEFAULT_VOICE))
    vision: dict = field(default_factory=lambda: dict(DEFAULT_VISION))
    business: dict = field(default_factory=lambda: dict(DEFAULT_BUSINESS))

    def validate(self) -> None:
        if not isinstance(self.model, str) or not self.model.startswith("claude-") or len(self.model) > 100:
            raise ValueError("model debe ser un identificador de modelo de Claude")
        if self.effort not in EFFORT_LEVELS:
            raise ValueError(f"effort debe ser uno de {EFFORT_LEVELS}")
        if self.autonomy_level not in (1, 2, 3):
            raise ValueError("autonomy_level debe ser 1, 2 o 3")
        if self.language not in ("es", "en"):
            raise ValueError("language debe ser 'es' o 'en'")
        if not isinstance(self.user_name, str) or len(self.user_name) > 80:
            raise ValueError("user_name demasiado largo")
        for name in (*self.allowlist, *self.blocklist, *self.confirmlist):
            if not isinstance(name, str) or not _NAME.match(name):
                raise ValueError(f"nombre de herramienta inválido: {name!r}")
        if not all(isinstance(k, str) and isinstance(v, bool) for k, v in self.agents_enabled.items()):
            raise ValueError("agents_enabled debe ser un objeto {agente: bool}")
        if not isinstance(self.memory_auto_recall, bool):
            raise ValueError("memory_auto_recall debe ser booleano")
        if not isinstance(self.allowed_roots, list) or not all(
            isinstance(r, str) and 0 < len(r) < 400 for r in self.allowed_roots
        ):
            raise ValueError("allowed_roots debe ser una lista de rutas")
        if not isinstance(self.apps, dict) or not all(
            isinstance(k, str) and isinstance(v, str) and 0 < len(k) <= 60 and 0 < len(v) < 400
            for k, v in self.apps.items()
        ):
            raise ValueError("apps debe ser un objeto {alias: ruta}")
        if not isinstance(self.commands, list) or len(self.commands) > 50:
            raise ValueError("commands debe ser una lista (máximo 50)")
        names = set()
        for cmd in self.commands:
            if not isinstance(cmd, dict) or not _NAME.match(str(cmd.get("name", ""))):
                raise ValueError("cada comando necesita un 'name' en minúsculas sin espacios")
            argv = cmd.get("argv")
            if not isinstance(argv, list) or not argv or not all(isinstance(a, str) and a for a in argv):
                raise ValueError(f"comando {cmd.get('name')}: 'argv' debe ser una lista de textos")
            if not isinstance(cmd.get("safe", False), bool) or not isinstance(cmd.get("description", ""), str):
                raise ValueError(f"comando {cmd.get('name')}: 'safe' booleano y 'description' texto")
            if cmd["name"] in names:
                raise ValueError(f"comando duplicado: {cmd['name']}")
            names.add(cmd["name"])
        v = self.voice
        if (
            not isinstance(v, dict)
            or v.get("mode") not in VOICE_MODES
            or v.get("stt_model") not in STT_MODELS
            or v.get("speak_replies") not in SPEAK_MODES
            or not _unit(v.get("sensitivity"))
            or not _unit(v.get("tts_volume"))
            or not isinstance(v.get("tts_rate"), (int, float))
            or not 0.5 <= v["tts_rate"] <= 2
            or not isinstance(v.get("tts_enabled"), bool)
            or not isinstance(v.get("barge_in"), bool)
            or not isinstance(v.get("tts_voice"), str)
            or not isinstance(v.get("wake_word"), str)
            or not 2 <= len(v["wake_word"].strip()) <= 30
        ):
            raise ValueError("ajustes de voz inválidos")
        mw = self.vision.get("max_width") if isinstance(self.vision, dict) else None
        if not isinstance(mw, int) or not 640 <= mw <= 2560:
            raise ValueError("vision.max_width debe estar entre 640 y 2560")
        cur = self.business.get("currency") if isinstance(self.business, dict) else None
        if not isinstance(cur, str) or not re.fullmatch(r"[A-Z]{3}", cur):
            raise ValueError("business.currency debe ser un código ISO de 3 letras (ARS, USD...)")

    def as_dict(self) -> dict:
        return asdict(self)


def _unit(x: object) -> bool:
    return isinstance(x, (int, float)) and not isinstance(x, bool) and 0 <= x <= 1


_NESTED = ("agents_enabled", "voice", "vision", "business")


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
        base = defaults.as_dict()
        merged = {k: v for k, v in stored.items() if k in base}
        for key in _NESTED:  # los valores nuevos de versiones posteriores conservan su predeterminado
            if isinstance(merged.get(key), dict):
                merged[key] = {**base[key], **merged[key]}
        result = RuntimeSettings(**{**base, **merged})
        try:
            result.validate()
        except ValueError:
            return defaults
        return result

    def update(self, patch: dict) -> RuntimeSettings:
        if not isinstance(patch, dict):
            raise ValueError("los ajustes deben ser un objeto")
        current = self.load().as_dict()
        unknown = set(patch) - set(current)
        if unknown:
            raise ValueError(f"ajustes desconocidos: {sorted(unknown)}")
        patch = dict(patch)
        for key in _NESTED:
            if key in patch:
                if not isinstance(patch[key], dict):
                    raise ValueError(f"{key} debe ser un objeto")
                extra = set(patch[key]) - set(current[key]) if key != "agents_enabled" else set()
                if extra:
                    raise ValueError(f"ajustes desconocidos en {key}: {sorted(extra)}")
                patch[key] = {**current[key], **patch[key]}
        new = RuntimeSettings(**{**current, **patch})
        new.validate()
        self.db.execute(
            "INSERT INTO settings (key, value) VALUES (?, ?)"
            " ON CONFLICT(key) DO UPDATE SET value = excluded.value",
            (self.KEY, json.dumps(new.as_dict(), ensure_ascii=False)),
        )
        return new
