"""Agentes Memory y Productivity: recuerdos, proyectos y tareas pendientes.

Riesgos:

* consultar (``recall``, ``list_memories``, ``list_projects``, ``list_tasks``): ``read``;
* guardar o modificar (``remember``, ``update_memory``, ``save_project``, tareas): ``action``
  (en nivel 2 piden confirmación salvo que estén en la lista permitida);
* borrar (``forget``, ``delete_task``): ``sensitive``, siempre con autorización.

Todo lo que se guarda pasa por el detector de secretos.
"""

from __future__ import annotations

import json
from typing import Any

from ..memory.store import CATEGORIES, PROJECT_STATUS, MemoryValidationError
from ..security.secrets_guard import SecretRejected
from ..services import Services
from .base import Risk, Tool, ToolRegistry, ToolResult


def _json(data: Any) -> str:
    return json.dumps(data, ensure_ascii=False, default=str)


def _guard(fn):
    """Convierte errores de validación en resultados claros para Claude."""

    def wrapper(args: dict[str, Any]) -> ToolResult:
        try:
            return fn(args)
        except (MemoryValidationError, SecretRejected) as exc:
            return ToolResult.error(str(exc))

    return wrapper


_CAT = {"type": "string", "enum": list(CATEGORIES)}
_PROJECT = {"type": "string", "maxLength": 80, "description": "Nombre del proyecto (se crea si no existe)"}


def register(registry: ToolRegistry, services: Services) -> None:
    mem = services.memory

    # ------------------------------------------------------------------ recuerdos

    @_guard
    def remember(args: dict[str, Any]) -> ToolResult:
        m = mem.add(
            args["content"], args["category"], tags=args.get("tags"), importance=args.get("importance", 3),
            source="assistant", project=args.get("project"), expires_in_days=args.get("expires_in_days"),
        )
        if m.get("duplicate"):
            return ToolResult(True, _json({"already_known": True, "memory": m}), f"Ya lo sabía (#{m['id']})")
        return ToolResult(True, _json({"saved": True, "memory": m}), f"Recuerdo #{m['id']} guardado")

    @_guard
    def recall(args: dict[str, Any]) -> ToolResult:
        hits = mem.search(args["query"], limit=args.get("limit", 8), category=args.get("category"))
        data = [{**h.memory, "score": h.score, "semantic": h.semantic} for h in hits]
        mode = "híbrida" if mem.semantic_available() else "por texto"
        payload = {"results": data, "search_mode": mode}
        if not data:
            payload["note"] = "No hay recuerdos que coincidan. No inventes datos: di que no lo sabes."
        return ToolResult(True, _json(payload), f"{len(data)} recuerdos ({mode})")

    @_guard
    def list_memories(args: dict[str, Any]) -> ToolResult:
        items = mem.list(category=args.get("category"), project=args.get("project"), limit=args.get("limit", 50))
        return ToolResult(True, _json(items), f"{len(items)} recuerdos")

    @_guard
    def update_memory(args: dict[str, Any]) -> ToolResult:
        changes = {k: args[k] for k in ("content", "category", "tags", "importance", "project") if k in args}
        m = mem.update(args["id"], **changes)
        return ToolResult(True, _json(m), f"Recuerdo #{m['id']} actualizado")

    @_guard
    def forget(args: dict[str, Any]) -> ToolResult:
        if not mem.delete(args["id"]):
            return ToolResult.error(f"No existe el recuerdo #{args['id']}")
        return ToolResult(True, _json({"deleted": args["id"]}), f"Recuerdo #{args['id']} olvidado")

    def describe_forget(args: dict[str, Any]) -> str:
        m = mem.get(args.get("id", -1))
        return f"Olvidar el recuerdo #{args.get('id')}: «{m['content'][:160]}»" if m else f"Olvidar #{args.get('id')}"

    def describe_update(args: dict[str, Any]) -> str:
        m = mem.get(args.get("id", -1))
        before = f"«{m['content'][:120]}»" if m else "(inexistente)"
        after = f" → «{args['content'][:120]}»" if args.get("content") else ""
        return f"Modificar el recuerdo #{args.get('id')} {before}{after}"

    # ------------------------------------------------------------------ proyectos

    @_guard
    def save_project(args: dict[str, Any]) -> ToolResult:
        p = mem.upsert_project(args["name"], path=args.get("path"), description=args.get("description"),
                               status=args.get("status"))
        return ToolResult(True, _json(p), f"Proyecto «{p['name']}» guardado")

    @_guard
    def list_projects(args: dict[str, Any]) -> ToolResult:
        items = mem.projects(args.get("status"))
        return ToolResult(True, _json(items), f"{len(items)} proyectos")

    # ------------------------------------------------------------------ tareas

    @_guard
    def add_task(args: dict[str, Any]) -> ToolResult:
        t = mem.add_task(args["title"], notes=args.get("notes", ""), due=args.get("due"),
                         priority=args.get("priority", 2), project=args.get("project"))
        return ToolResult(True, _json(t), f"Tarea #{t['id']} creada")

    @_guard
    def list_tasks(args: dict[str, Any]) -> ToolResult:
        items = mem.tasks(include_done=args.get("include_done", False), project=args.get("project"),
                          limit=args.get("limit", 50))
        return ToolResult(True, _json(items), f"{len(items)} tareas")

    @_guard
    def update_task(args: dict[str, Any]) -> ToolResult:
        changes = {k: args[k] for k in ("title", "notes", "due", "priority", "project", "done") if k in args}
        t = mem.update_task(args["id"], **changes)
        verb = "completada" if changes.get("done") else "actualizada"
        return ToolResult(True, _json(t), f"Tarea #{t['id']} {verb}")

    @_guard
    def delete_task(args: dict[str, Any]) -> ToolResult:
        if not mem.delete_task(args["id"]):
            return ToolResult.error(f"No existe la tarea #{args['id']}")
        return ToolResult(True, _json({"deleted": args["id"]}), f"Tarea #{args['id']} eliminada")

    def describe_task(verb: str):
        def describe(args: dict[str, Any]) -> str:
            t = mem.task(args.get("id", -1))
            return f"{verb} la tarea #{args.get('id')}: «{t['title']}»" if t else f"{verb} la tarea #{args.get('id')}"
        return describe

    obj = lambda props, required=(): {  # noqa: E731
        "type": "object", "properties": props, "required": list(required), "additionalProperties": False,
    }

    tools = [
        Tool(
            "remember", "memory",
            "Guarda un dato duradero sobre el usuario para recordarlo en el futuro: información personal, "
            "preferencias, datos de proyectos o del negocio, decisiones tomadas en una conversación, o datos "
            "temporales (vencen solos). Guarda hechos concretos en una frase, en tercera persona "
            "(«Prefiere el café sin azúcar»). Úsalo cuando el usuario lo pida o cuando comparta algo claramente "
            "útil a futuro. Nunca guardes contraseñas, claves, códigos ni números de tarjeta.",
            obj({
                "content": {"type": "string", "minLength": 1, "maxLength": 2000},
                "category": _CAT,
                "tags": {"type": "array", "items": {"type": "string", "maxLength": 40}, "maxItems": 12},
                "importance": {"type": "integer", "minimum": 1, "maximum": 5,
                               "description": "5 = esencial (se recuerda siempre), 3 = normal"},
                "project": _PROJECT,
                "expires_in_days": {"type": "number", "exclusiveMinimum": 0, "maximum": 3650,
                                    "description": "Sólo para datos temporales (por defecto 7 días)"},
            }, ("content", "category")),
            Risk.ACTION, remember,
            describe=lambda a: f"Recordar ({CATEGORIES.get(a.get('category'), '?')}): «{a.get('content', '')[:200]}»",
        ),
        Tool(
            "recall", "memory",
            "Busca en la memoria permanente de JARVIS (búsqueda por texto y por significado). Úsalo antes de "
            "responder preguntas sobre el usuario, sus preferencias, proyectos o cosas que te contó antes.",
            obj({
                "query": {"type": "string", "minLength": 1, "maxLength": 500},
                "category": _CAT,
                "limit": {"type": "integer", "minimum": 1, "maximum": 30},
            }, ("query",)),
            Risk.READ, recall,
        ),
        Tool(
            "list_memories", "memory",
            "Lista los recuerdos guardados, opcionalmente por categoría o proyecto, del más reciente al más antiguo.",
            obj({"category": _CAT, "project": _PROJECT, "limit": {"type": "integer", "minimum": 1, "maximum": 200}}),
            Risk.READ, list_memories,
        ),
        Tool(
            "update_memory", "memory",
            "Corrige o actualiza un recuerdo existente (por id). Úsalo cuando un dato cambió en lugar de duplicarlo.",
            obj({
                "id": {"type": "integer", "minimum": 1},
                "content": {"type": "string", "minLength": 1, "maxLength": 2000},
                "category": _CAT,
                "tags": {"type": "array", "items": {"type": "string", "maxLength": 40}, "maxItems": 12},
                "importance": {"type": "integer", "minimum": 1, "maximum": 5},
                "project": _PROJECT,
            }, ("id",)),
            Risk.ACTION, update_memory, describe=describe_update,
        ),
        Tool(
            "forget", "memory",
            "Borra definitivamente un recuerdo (por id). Requiere autorización del usuario.",
            obj({"id": {"type": "integer", "minimum": 1}}, ("id",)),
            Risk.SENSITIVE, forget, describe=describe_forget,
        ),
        Tool(
            "save_project", "memory",
            "Crea o actualiza un proyecto del usuario (nombre, carpeta, descripción, estado).",
            obj({
                "name": {"type": "string", "minLength": 1, "maxLength": 80},
                "path": {"type": "string", "maxLength": 400, "description": "Carpeta del proyecto, si tiene"},
                "description": {"type": "string", "maxLength": 2000},
                "status": {"type": "string", "enum": list(PROJECT_STATUS)},
            }, ("name",)),
            Risk.ACTION, save_project,
            describe=lambda a: f"Guardar el proyecto «{a.get('name')}»",
        ),
        Tool(
            "list_projects", "memory",
            "Lista los proyectos del usuario con su estado, tareas abiertas y cantidad de recuerdos.",
            obj({"status": {"type": "string", "enum": list(PROJECT_STATUS)}}),
            Risk.READ, list_projects,
        ),
        Tool(
            "add_task", "productivity",
            "Agrega una tarea pendiente. 'due' es fecha local AAAA-MM-DD o AAAA-MM-DDTHH:MM; calcúlala a partir "
            "de la fecha actual del contexto.",
            obj({
                "title": {"type": "string", "minLength": 1, "maxLength": 200},
                "notes": {"type": "string", "maxLength": 2000},
                "due": {"type": "string", "maxLength": 19},
                "priority": {"type": "integer", "enum": [1, 2, 3], "description": "1 alta, 2 normal, 3 baja"},
                "project": _PROJECT,
            }, ("title",)),
            Risk.ACTION, add_task,
            describe=lambda a: f"Agregar la tarea «{a.get('title')}»" + (f" para {a['due']}" if a.get("due") else ""),
        ),
        Tool(
            "list_tasks", "productivity",
            "Lista las tareas pendientes (ordenadas por vencimiento y prioridad), opcionalmente con las completadas.",
            obj({
                "include_done": {"type": "boolean"},
                "project": _PROJECT,
                "limit": {"type": "integer", "minimum": 1, "maximum": 200},
            }),
            Risk.READ, list_tasks,
        ),
        Tool(
            "update_task", "productivity",
            "Modifica una tarea o la marca como completada (done: true) o pendiente (done: false).",
            obj({
                "id": {"type": "integer", "minimum": 1},
                "title": {"type": "string", "minLength": 1, "maxLength": 200},
                "notes": {"type": "string", "maxLength": 2000},
                "due": {"type": ["string", "null"], "maxLength": 19},
                "priority": {"type": "integer", "enum": [1, 2, 3]},
                "project": _PROJECT,
                "done": {"type": "boolean"},
            }, ("id",)),
            Risk.ACTION, update_task, describe=describe_task("Actualizar"),
        ),
        Tool(
            "delete_task", "productivity",
            "Elimina una tarea definitivamente. Requiere autorización. Para cerrarla usa update_task con done.",
            obj({"id": {"type": "integer", "minimum": 1}}, ("id",)),
            Risk.SENSITIVE, delete_task, describe=describe_task("Eliminar"),
        ),
    ]
    for tool in tools:
        registry.register(tool)
