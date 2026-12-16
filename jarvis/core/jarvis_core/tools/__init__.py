"""Herramientas de JARVIS agrupadas por agente."""

from .base import AGENTS, Agent, Risk, Tool, ToolRegistry, ToolResult


def build_registry() -> ToolRegistry:
    """Registro con todas las herramientas implementadas hasta la fase actual."""
    from . import system

    registry = ToolRegistry()
    system.register(registry)
    return registry


__all__ = ["AGENTS", "Agent", "Risk", "Tool", "ToolRegistry", "ToolResult", "build_registry"]
