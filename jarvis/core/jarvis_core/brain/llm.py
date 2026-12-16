"""Proveedor de lenguaje: Claude vía SDK oficial de Anthropic.

El coordinador sólo conoce :class:`LLMProvider`, de modo que otros proveedores se
pueden añadir (Fase 13 del panel de configuración) sin cambiar el bucle de agente.
"""

from __future__ import annotations

import logging
from collections.abc import Awaitable, Callable
from dataclasses import dataclass, field
from typing import Any, Protocol

import anthropic

log = logging.getLogger(__name__)

TextCallback = Callable[[str], Awaitable[None]]

# Modelos que admiten el fallback del lado servidor ante rechazos.
_FALLBACK_MODELS = {
    "claude-opus-5-5",
    "claude-opus-5",
    "claude-sonnet-5-5",
    "claude-fable-5-2",
    "claude-fable-5-1",
}
FALLBACK_BETA = "server-side-fallback-2026-07-01"
MAX_OUTPUT_TOKENS = 32000


@dataclass
class ToolUse:
    id: str
    name: str
    input: Any


@dataclass
class TurnResult:
    content: list[dict[str, Any]]  # bloques tal como se deben reenviar a la API
    stop_reason: str | None
    model: str
    text: str
    tool_uses: list[ToolUse] = field(default_factory=list)
    usage: dict[str, int] = field(default_factory=dict)


class LLMError(Exception):
    """Error del proveedor con un código estable para la interfaz."""

    def __init__(self, code: str, message: str) -> None:
        super().__init__(message)
        self.code = code
        self.message = message


class LLMProvider(Protocol):
    async def stream_turn(
        self,
        *,
        system: str,
        messages: list[dict[str, Any]],
        tools: list[dict[str, Any]],
        on_text: TextCallback,
    ) -> TurnResult: ...


class ClaudeProvider:
    def __init__(self, *, api_key: str | None, model: str, effort: str) -> None:
        self.model = model
        self.effort = effort
        try:
            # api_key=None: el SDK resuelve ANTHROPIC_API_KEY o el perfil de `ant auth login`.
            self._client = anthropic.AsyncAnthropic(api_key=api_key) if api_key else anthropic.AsyncAnthropic()
        except anthropic.AnthropicError as exc:
            raise LLMError("not_configured", "Configura tu clave de API de Claude en Configuración.") from exc

    async def stream_turn(
        self,
        *,
        system: str,
        messages: list[dict[str, Any]],
        tools: list[dict[str, Any]],
        on_text: TextCallback,
    ) -> TurnResult:
        kwargs: dict[str, Any] = {
            "model": self.model,
            "max_tokens": MAX_OUTPUT_TOKENS,
            "system": system,
            "messages": messages,
            "output_config": {"effort": self.effort},
            # Caché automática del prefijo (herramientas + sistema + historial).
            "cache_control": {"type": "ephemeral"},
        }
        if tools:
            kwargs["tools"] = tools
        if self.model in _FALLBACK_MODELS:
            kwargs["betas"] = [FALLBACK_BETA]
            kwargs["fallbacks"] = "default"

        try:
            async with self._client.beta.messages.stream(**kwargs) as stream:
                async for event in stream:
                    if event.type == "text" and event.text:
                        await on_text(event.text)
                final = await stream.get_final_message()
        except TypeError as exc:
            if not _is_missing_credentials(exc):
                raise
            raise LLMError("not_configured", "Configura tu clave de API de Claude en Configuración.") from exc
        except ValueError as exc:
            # JSON de entrada de herramienta imposible de interpretar (streaming eager).
            raise LLMError("invalid_tool_json", "Claude generó una entrada de herramienta ilegible.") from exc
        except anthropic.AuthenticationError as exc:
            raise LLMError("auth", "La clave de API de Claude no es válida.") from exc
        except anthropic.PermissionDeniedError as exc:
            raise LLMError("auth", "La clave de API no tiene permiso para este modelo.") from exc
        except anthropic.NotFoundError as exc:
            raise LLMError("api", f"El modelo {self.model} no existe o no está disponible.") from exc
        except anthropic.RateLimitError as exc:
            raise LLMError("rate_limit", "Límite de uso de la API alcanzado; intenta en unos minutos.") from exc
        except anthropic.APIStatusError as exc:
            raise LLMError("api", f"Error de la API de Claude ({exc.status_code}).") from exc
        except anthropic.APIConnectionError as exc:
            raise LLMError("network", "No hay conexión con la API de Claude.") from exc
        except anthropic.AnthropicError as exc:
            raise LLMError("not_configured", "Configura tu clave de API de Claude en Configuración.") from exc

        content = [block.model_dump(mode="json", exclude_none=True) for block in final.content]
        text = "".join(b.text for b in final.content if b.type == "text")
        tool_uses = [ToolUse(b.id, b.name, b.input) for b in final.content if b.type == "tool_use"]
        u = final.usage
        usage = {
            "input_tokens": u.input_tokens or 0,
            "output_tokens": u.output_tokens or 0,
            "cache_read_input_tokens": getattr(u, "cache_read_input_tokens", 0) or 0,
            "cache_creation_input_tokens": getattr(u, "cache_creation_input_tokens", 0) or 0,
        }
        return TurnResult(content, final.stop_reason, final.model, text, tool_uses, usage)

    async def list_models(self) -> list[dict[str, str]]:
        try:
            models = [m async for m in self._client.models.list()]
        except TypeError as exc:
            if not _is_missing_credentials(exc):
                raise
            raise LLMError("not_configured", "Configura tu clave de API de Claude.") from exc
        except anthropic.AuthenticationError as exc:
            raise LLMError("auth", "La clave de API de Claude no es válida.") from exc
        except anthropic.APIConnectionError as exc:
            raise LLMError("network", "No hay conexión con la API de Claude.") from exc
        except anthropic.APIStatusError as exc:
            raise LLMError("api", f"Error de la API de Claude ({exc.status_code}).") from exc
        except anthropic.AnthropicError as exc:
            raise LLMError("not_configured", "Configura tu clave de API de Claude.") from exc
        return [{"id": m.id, "display_name": m.display_name} for m in models]


def _is_missing_credentials(exc: TypeError) -> bool:
    # Sin clave ni perfil, el SDK falla al construir las cabeceras de autenticación.
    return "authentication" in str(exc).lower()
