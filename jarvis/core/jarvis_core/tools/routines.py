"""Agente Productivity — rutinas programadas.

Crear o cambiar una rutina programa acciones futuras que JARVIS hará solo: siempre
pide autorización (riesgo sensible) mostrando nombre, horario e instrucciones
exactas. Pausar o borrar es una acción común.
"""

from __future__ import annotations

import json
from typing import Any

from ..automation import RoutineError, ScheduleError, describe, validate
from ..security.secrets_guard import SecretRejected
from ..services import Services
from .base import Risk, Tool, ToolRegistry, ToolResult

SCHEDULE_SCHEMA = {
    "type": "object",
    "description": "Horario en hora local. once: {type:'once', at:'AAAA-MM-DDTHH:MM'}; daily: {type:'daily', "
                   "time:'HH:MM', days:[0..6] (0=lunes; omitir = todos)}; monthly: {type:'monthly', day:1..28, "
                   "time:'HH:MM'}; interval: {type:'interval', minutes:15..10080}.",
    "properties": {
        "type": {"type": "string", "enum": ["once", "daily", "monthly", "interval"]},
        "at": {"type": "string"}, "time": {"type": "string"},
        "days": {"type": "array", "items": {"type": "integer", "minimum": 0, "maximum": 6}},
        "day": {"type": "integer", "minimum": 1, "maximum": 28},
        "minutes": {"type": "integer", "minimum": 15, "maximum": 10080},
    },
    "required": ["type"],
    "additionalProperties": False,
}


def _json(data: Any) -> str:
    return json.dumps(data, ensure_ascii=False, default=str)


def _public(r: dict[str, Any]) -> dict[str, Any]:
    keys = ("id", "name", "prompt", "schedule_text", "enabled", "notify", "next_run_at", "last_run")
    return {k: r.get(k) for k in keys}


def _when(spec: Any) -> str:
    try:
        return describe(validate(spec))
    except (ScheduleError, KeyError, TypeError):
        return f"horario inválido {spec!r}"


def register(registry: ToolRegistry, services: Services) -> None:
    store = services.routines

    def safe(fn):
        def wrapper(args: dict[str, Any]) -> ToolResult:
            try:
                return fn(args)
            except (RoutineError, ScheduleError, SecretRejected) as exc:
                return ToolResult.error(str(exc))
        return wrapper

    def resolve(ref: Any) -> dict[str, Any]:
        r = store.find(ref)
        if r is None:
            raise RoutineError(f"No encontré la rutina «{ref}»")
        return r

    def list_routines(args: dict[str, Any]) -> ToolResult:
        items = [_public(r) for r in store.list()]
        return ToolResult(True, _json({"routines": items}), f"{len(items)} rutinas")

    @safe
    def create_routine(args: dict[str, Any]) -> ToolResult:
        r = store.add(args["name"], args["prompt"], args["schedule"], notify=args.get("notify", True))
        return ToolResult(True, _json(_public(r)), f"Rutina «{r['name']}»: {r['schedule_text']}")

    @safe
    def update_routine(args: dict[str, Any]) -> ToolResult:
        r = resolve(args["routine"])
        changes = {k: args[k] for k in ("name", "prompt", "schedule", "enabled", "notify") if k in args}
        r = store.update(r["id"], **changes)
        state = "activa" if r["enabled"] else "en pausa"
        return ToolResult(True, _json(_public(r)), f"Rutina «{r['name']}» actualizada ({state})")

    @safe
    def delete_routine(args: dict[str, Any]) -> ToolResult:
        r = resolve(args["routine"])
        store.delete(r["id"])
        return ToolResult(True, _json({"deleted": r["name"]}), f"Rutina «{r['name']}» eliminada")

    @safe
    def routine_history(args: dict[str, Any]) -> ToolResult:
        rid = resolve(args["routine"])["id"] if args.get("routine") else None
        runs = store.runs(rid, limit=args.get("limit", 10))
        return ToolResult(True, _json({"runs": runs}), f"{len(runs)} ejecuciones")

    def assess_update(args: dict[str, Any]) -> tuple[Risk, str | None]:
        only_pausing = set(args) <= {"routine", "enabled", "notify"} and args.get("enabled") is not True
        return (Risk.ACTION, None) if only_pausing else (Risk.SENSITIVE, "Cambia lo que JARVIS hará solo")

    def describe_update(a: dict[str, Any]) -> str:
        parts = [f"Modificar la rutina «{a.get('routine')}»:"]
        if "name" in a:
            parts.append(f"nombre → {a['name']}")
        if "schedule" in a:
            parts.append(f"horario → {_when(a['schedule'])}")
        if "prompt" in a:
            parts.append(f"instrucciones → «{a['prompt']}»")
        if "enabled" in a:
            parts.append("reactivar" if a["enabled"] else "pausar")
        if "notify" in a:
            parts.append("con aviso" if a["notify"] else "sin aviso")
        return " ".join(parts)

    ref = {"type": ["string", "integer"], "description": "Nombre o número de la rutina."}
    name = {"type": "string", "minLength": 2, "maxLength": 80}
    prompt = {"type": "string", "minLength": 5, "maxLength": 4000,
              "description": "Instrucciones que JARVIS ejecutará en cada corrida, como si el usuario las pidiera."}
    for tool in (
        Tool("list_routines", "productivity", "Lista las rutinas programadas con su horario y próxima ejecución.",
             {"type": "object", "properties": {}, "additionalProperties": False}, Risk.READ, list_routines),
        Tool("create_routine", "productivity",
             "Programa una rutina: instrucciones que JARVIS ejecutará solo según un horario (p. ej. 'cada día a las "
             "8: resumen de tareas'). Respeta el nivel de autonomía y pide autorización como cualquier turno.",
             {"type": "object", "properties": {"name": name, "prompt": prompt, "schedule": SCHEDULE_SCHEMA,
                                               "notify": {"type": "boolean"}},
              "required": ["name", "prompt", "schedule"], "additionalProperties": False},
             Risk.SENSITIVE, create_routine,
             describe=lambda a: f"Programar la rutina «{a.get('name')}» — {_when(a.get('schedule'))}: "
                                f"«{a.get('prompt')}»"),
        Tool("update_routine", "productivity",
             "Cambia una rutina (nombre, instrucciones, horario), la pausa (enabled=false) o la reactiva.",
             {"type": "object", "properties": {"routine": ref, "name": name, "prompt": prompt,
                                               "schedule": SCHEDULE_SCHEMA, "enabled": {"type": "boolean"},
                                               "notify": {"type": "boolean"}},
              "required": ["routine"], "additionalProperties": False},
             Risk.ACTION, update_routine, assess=assess_update, describe=describe_update),
        Tool("delete_routine", "productivity", "Elimina una rutina programada y su historial.",
             {"type": "object", "properties": {"routine": ref}, "required": ["routine"], "additionalProperties": False},
             Risk.ACTION, delete_routine, describe=lambda a: f"Eliminar la rutina «{a.get('routine')}»"),
        Tool("routine_history", "productivity", "Últimas ejecuciones de una rutina (o de todas) con su resultado.",
             {"type": "object", "properties": {"routine": ref, "limit": {"type": "integer", "minimum": 1,
                                                                          "maximum": 50}},
              "additionalProperties": False}, Risk.READ, routine_history),
    ):
        registry.register(tool)
