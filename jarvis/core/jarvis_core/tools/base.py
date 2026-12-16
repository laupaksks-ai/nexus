"""Herramientas: contrato común y registro.

Cada herramienta pertenece a un **agente** (dominio), declara un **riesgo base** y
puede elevarlo según la entrada concreta con :meth:`Tool.assess`. La ejecución nunca
se hace directamente desde el modelo: el coordinador consulta el motor de políticas.
"""

from __future__ import annotations

import asyncio
import inspect
from collections.abc import Awaitable, Callable
from dataclasses import dataclass, field
from enum import IntEnum
from typing import Any

import jsonschema


class Risk(IntEnum):
    READ = 0
    ACTION = 1
    SENSITIVE = 2
    FORBIDDEN = 3

    @property
    def label(self) -> str:
        return self.name.lower()


@dataclass(frozen=True)
class Agent:
    id: str
    name: str
    description: str
    phase: int  # fase en que el agente queda disponible


# Catálogo de agentes. Sólo los que tienen herramientas registradas están disponibles.
AGENTS: dict[str, Agent] = {
    a.id: a
    for a in (
        Agent("system", "System", "Estado del equipo, fecha y hora, procesos", 3),
        Agent("memory", "Memory", "Recuerdos, preferencias, decisiones y proyectos", 5),
        Agent("productivity", "Productivity", "Tareas pendientes, rutinas y tareas programadas", 5),
        Agent("computer", "Computer", "Aplicaciones, ventanas, archivos, teclado, mouse y volumen", 6),
        Agent("vision", "Vision", "Captura y análisis de pantalla e imágenes", 7),
        Agent("research", "Research", "Investigación web con fuentes e informes", 8),
        Agent("developer", "Developer", "Asistencia de programación sobre tus proyectos", 8),
        Agent("business", "Business", "Ingresos, egresos, stock, clientes y reparaciones", 10),
    )
}


@dataclass
class ToolResult:
    ok: bool
    content: str  # texto que recibe Claude (JSON o texto)
    summary: str  # resumen corto para la interfaz y la auditoría
    # Imágenes que recibe Claude: [{"media_type": "image/jpeg", "data": <base64>}]
    images: list[dict[str, str]] = field(default_factory=list)
    # Miniatura (data URL) que la interfaz muestra al usuario: lo que JARVIS vio, visible.
    preview: str | None = None

    @classmethod
    def error(cls, message: str) -> ToolResult:
        return cls(False, message, message[:200])


Handler = Callable[[dict[str, Any]], ToolResult | Awaitable[ToolResult]]


@dataclass
class Tool:
    name: str
    agent: str
    description: str
    input_schema: dict[str, Any]
    risk: Risk
    handler: Handler
    # Eleva el riesgo según la entrada (p. ej. un comando que borra). Nunca lo reduce.
    assess: Callable[[dict[str, Any]], tuple[Risk, str | None]] | None = None
    # Descripción legible de la acción para el diálogo de confirmación.
    describe: Callable[[dict[str, Any]], str] | None = None
    _validator: Any = field(default=None, init=False, repr=False)

    def __post_init__(self) -> None:
        if self.agent not in AGENTS:
            raise ValueError(f"agente desconocido: {self.agent}")
        jsonschema.Draft202012Validator.check_schema(self.input_schema)
        self._validator = jsonschema.Draft202012Validator(self.input_schema)

    def validate(self, args: Any) -> str | None:
        """Devuelve un mensaje de error si la entrada no cumple el esquema."""
        if not isinstance(args, dict):
            return "la entrada debe ser un objeto JSON"
        error = jsonschema.exceptions.best_match(self._validator.iter_errors(args))
        return None if error is None else f"entrada inválida: {error.message}"

    def effective_risk(self, args: dict[str, Any]) -> tuple[Risk, str | None]:
        if self.assess is None:
            return self.risk, None
        risk, reason = self.assess(args)
        return (max(risk, self.risk), reason)

    def describe_call(self, args: dict[str, Any]) -> str:
        return self.describe(args) if self.describe else f"{self.name}({args})"

    def api_definition(self) -> dict[str, Any]:
        return {
            "name": self.name,
            "description": self.description,
            "input_schema": self.input_schema,
            # Streaming de entradas; el coordinador valida cada entrada antes de ejecutar.
            "eager_input_streaming": True,
        }

    async def run(self, args: dict[str, Any]) -> ToolResult:
        try:
            if inspect.iscoroutinefunction(self.handler):
                return await self.handler(args)
            # Las herramientas síncronas (psutil, Win32) no bloquean el bucle de eventos.
            return await asyncio.to_thread(self.handler, args)
        except Exception as exc:  # la herramienta falla, JARVIS no
            return ToolResult.error(f"{type(exc).__name__}: {exc}")


class ToolRegistry:
    def __init__(self) -> None:
        self._tools: dict[str, Tool] = {}

    def register(self, tool: Tool) -> Tool:
        if tool.name in self._tools:
            raise ValueError(f"herramienta duplicada: {tool.name}")
        self._tools[tool.name] = tool
        return tool

    def get(self, name: str) -> Tool | None:
        return self._tools.get(name)

    def all(self) -> list[Tool]:
        # Orden estable: el prefijo de la petición no cambia entre turnos (caché de prompt).
        return sorted(self._tools.values(), key=lambda t: (t.agent, t.name))

    def agents_with_tools(self) -> set[str]:
        return {t.agent for t in self._tools.values()}
