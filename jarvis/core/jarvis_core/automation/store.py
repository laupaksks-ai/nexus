"""Rutinas y su historial de ejecuciones (SQLite)."""

from __future__ import annotations

import json
from collections.abc import Callable
from datetime import datetime
from typing import Any

from ..security.secrets_guard import ensure_no_secret
from ..storage.db import Database, utcnow
from . import schedule as sched

MAX_PROMPT = 4000
RUN_STATUSES = ("running", "done", "error", "cancelled", "refused", "skipped")


class RoutineError(ValueError):
    pass


def _local(dt: datetime | None) -> str | None:
    return dt.isoformat(timespec="minutes") if dt else None


class RoutineStore:
    def __init__(self, db: Database, *, now: Callable[[], datetime] = datetime.now) -> None:
        self.db = db
        self.now = now

    # ------------------------------------------------------------------ rutinas

    def _row(self, row: Any) -> dict[str, Any]:
        d = dict(row)
        d["schedule"] = json.loads(d["schedule"])
        d["schedule_text"] = sched.describe(d["schedule"])
        d["enabled"] = bool(d["enabled"])
        d["notify"] = bool(d["notify"])
        last = self.db.query(
            "SELECT id, status, trigger, summary, conversation_id, started_at, finished_at FROM routine_runs"
            " WHERE routine_id = ? ORDER BY id DESC LIMIT 1", (d["id"],))
        d["last_run"] = dict(last[0]) if last else None
        return d

    def get(self, routine_id: int) -> dict[str, Any] | None:
        rows = self.db.query("SELECT * FROM routines WHERE id = ?", (routine_id,))
        return self._row(rows[0]) if rows else None

    def find(self, ref: int | str) -> dict[str, Any] | None:
        if isinstance(ref, int) or (isinstance(ref, str) and ref.isdigit()):
            return self.get(int(ref))
        rows = self.db.query("SELECT * FROM routines WHERE name = ? COLLATE NOCASE", (str(ref).strip(),))
        return self._row(rows[0]) if rows else None

    def list(self) -> list[dict[str, Any]]:
        rows = self.db.query("SELECT * FROM routines ORDER BY enabled DESC, next_run_at IS NULL, next_run_at, name")
        return [self._row(r) for r in rows]

    @staticmethod
    def _clean(name: Any, prompt: Any) -> tuple[str, str]:
        name = " ".join(str(name or "").split())
        prompt = str(prompt or "").strip()
        if not 2 <= len(name) <= 80:
            raise RoutineError("El nombre de la rutina debe tener entre 2 y 80 caracteres")
        if not 5 <= len(prompt) <= MAX_PROMPT:
            raise RoutineError(f"Las instrucciones deben tener entre 5 y {MAX_PROMPT} caracteres")
        ensure_no_secret(name, prompt)
        return name, prompt

    def add(self, name: str, prompt: str, schedule: dict[str, Any], *, enabled: bool = True,
            notify: bool = True) -> dict[str, Any]:
        name, prompt = self._clean(name, prompt)
        now = self.now()
        spec = sched.validate(schedule, now=now)
        if self.find(name) is not None:
            raise RoutineError(f"Ya existe una rutina llamada «{name}»")
        ts = utcnow()
        cur = self.db.execute(
            "INSERT INTO routines (name, prompt, schedule, enabled, notify, next_run_at, created_at, updated_at)"
            " VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
            (name, prompt, json.dumps(spec), int(enabled), int(notify),
             _local(sched.next_run(spec, now)) if enabled else None, ts, ts),
        )
        return self.get(int(cur.lastrowid)) or {}

    def update(self, routine_id: int, **changes: Any) -> dict[str, Any]:
        current = self.get(routine_id)
        if current is None:
            raise RoutineError(f"No existe la rutina #{routine_id}")
        name, prompt = self._clean(changes.get("name") or current["name"], changes.get("prompt") or current["prompt"])
        if name.lower() != current["name"].lower() and self.find(name) is not None:
            raise RoutineError(f"Ya existe una rutina llamada «{name}»")
        now = self.now()
        spec = current["schedule"]
        if changes.get("schedule") is not None:
            spec = sched.validate(changes["schedule"], now=now)
        enabled = current["enabled"] if changes.get("enabled") is None else bool(changes["enabled"])
        notify = current["notify"] if changes.get("notify") is None else bool(changes["notify"])
        nxt = sched.next_run(spec, now) if enabled else None
        if enabled and nxt is None:
            raise RoutineError("Esa rutina única ya pasó: indica una fecha futura para reactivarla")
        self.db.execute(
            "UPDATE routines SET name = ?, prompt = ?, schedule = ?, enabled = ?, notify = ?, next_run_at = ?,"
            " updated_at = ? WHERE id = ?",
            (name, prompt, json.dumps(spec), int(enabled), int(notify), _local(nxt), utcnow(), routine_id),
        )
        return self.get(routine_id) or {}

    def delete(self, routine_id: int) -> bool:
        return self.db.execute("DELETE FROM routines WHERE id = ?", (routine_id,)).rowcount > 0

    def due(self, now: datetime) -> list[dict[str, Any]]:
        rows = self.db.query(
            "SELECT * FROM routines WHERE enabled = 1 AND next_run_at IS NOT NULL AND next_run_at <= ?"
            " ORDER BY next_run_at, id", (_local(now),))
        return [self._row(r) for r in rows]

    def advance(self, routine_id: int, now: datetime, *, ran: bool) -> None:
        """Calcula la próxima ejecución tras correr (o saltear) la rutina; las únicas se desactivan."""
        r = self.get(routine_id)
        if r is None:
            return
        nxt = sched.next_run(r["schedule"], now) if r["enabled"] else None
        self.db.execute(
            "UPDATE routines SET next_run_at = ?, enabled = ?, last_run_at = COALESCE(?, last_run_at) WHERE id = ?",
            (_local(nxt), int(r["enabled"] and nxt is not None), _local(now) if ran else None, routine_id),
        )

    # ------------------------------------------------------------------ ejecuciones

    def start_run(self, routine_id: int, trigger: str) -> int:
        cur = self.db.execute(
            "INSERT INTO routine_runs (routine_id, trigger, status, started_at) VALUES (?, ?, 'running', ?)",
            (routine_id, trigger, utcnow()))
        return int(cur.lastrowid)

    def finish_run(self, run_id: int, status: str, *, summary: str = "", conversation_id: str | None = None) -> None:
        if status not in RUN_STATUSES:
            raise ValueError(status)
        self.db.execute(
            "UPDATE routine_runs SET status = ?, summary = ?, conversation_id = COALESCE(?, conversation_id),"
            " finished_at = ? WHERE id = ?",
            (status, summary[:1000], conversation_id, utcnow(), run_id))

    def record_skip(self, routine_id: int, reason: str) -> int:
        ts = utcnow()
        cur = self.db.execute(
            "INSERT INTO routine_runs (routine_id, trigger, status, summary, started_at, finished_at)"
            " VALUES (?, 'schedule', 'skipped', ?, ?, ?)", (routine_id, reason, ts, ts))
        return int(cur.lastrowid)

    def run(self, run_id: int) -> dict[str, Any] | None:
        rows = self.db.query(
            "SELECT rr.*, r.name AS routine FROM routine_runs rr LEFT JOIN routines r ON r.id = rr.routine_id"
            " WHERE rr.id = ?", (run_id,))
        return dict(rows[0]) if rows else None

    def runs(self, routine_id: int | None = None, limit: int = 50) -> list[dict[str, Any]]:
        where, params = ("WHERE rr.routine_id = ?", (routine_id,)) if routine_id else ("", ())
        rows = self.db.query(
            "SELECT rr.*, r.name AS routine FROM routine_runs rr LEFT JOIN routines r ON r.id = rr.routine_id"
            f" {where} ORDER BY rr.id DESC LIMIT ?", (*params, max(1, min(limit, 500))))
        return [dict(r) for r in rows]

    def interrupted_runs(self) -> int:
        """Al arrancar: las ejecuciones que quedaron 'running' (cierre inesperado) pasan a error."""
        return self.db.execute(
            "UPDATE routine_runs SET status = 'error', summary = 'Interrumpida: JARVIS se cerró durante la ejecución',"
            " finished_at = ? WHERE status = 'running'", (utcnow(),)).rowcount

    # ------------------------------------------------------------------ recordatorios

    def due_reminders(self, now: datetime) -> list[dict[str, Any]]:
        rows = self.db.query(
            "SELECT id, title, due FROM tasks WHERE done = 0 AND reminded_at IS NULL AND due LIKE '%T%' AND due <= ?"
            " ORDER BY due", (_local(now),))
        return [dict(r) for r in rows]

    def mark_reminded(self, task_id: int) -> None:
        self.db.execute("UPDATE tasks SET reminded_at = ? WHERE id = ?", (utcnow(), task_id))
