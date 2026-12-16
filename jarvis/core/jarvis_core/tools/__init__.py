"""Herramientas de JARVIS agrupadas por agente."""

from __future__ import annotations

from typing import TYPE_CHECKING

from .base import AGENTS, Agent, Risk, Tool, ToolRegistry, ToolResult

if TYPE_CHECKING:
    from ..services import Services


def build_registry(services: Services | None = None) -> ToolRegistry:
    """Registro con todas las herramientas implementadas.

    Las herramientas que necesitan datos (memoria, tareas...) sólo se registran si se
    pasan los servicios del núcleo.
    """
    from . import system

    registry = ToolRegistry()
    system.register(registry)
    if services is not None:
        from . import business, computer, developer, files, memory, research, routines, vision

        memory.register(registry, services)
        files.register(registry, services)
        computer.register(registry, services)
        vision.register(registry, services)
        research.register(registry, services)
        developer.register(registry, services)
        routines.register(registry, services)
        business.register(registry, services)
    return registry


__all__ = ["AGENTS", "Agent", "Risk", "Tool", "ToolRegistry", "ToolResult", "build_registry"]
