"""JARVIS CORE: coordinador del bucle de agente.

Un turno:

1. Guarda el mensaje del usuario (con contexto: fecha y recuerdos relevantes) y arma
   el historial completo de la conversación.
2. Envía a Claude sólo las herramientas que el motor de políticas ofrece, más la
   investigación web del servidor si el agente Research está activo.
3. Transmite el texto en streaming a la interfaz.
4. Por cada herramienta pedida: valida la entrada, consulta la política, pide
   confirmación si corresponde, ejecuta, registra en la auditoría y devuelve el
   resultado (texto y, si hay, imágenes) a Claude.
5. Repite hasta que Claude termina o se alcanza el tope de rondas.

El historial que se guarda siempre es válido para la API: un mensaje del asistente
con ``tool_use`` se persiste junto con todos sus ``tool_result`` (aunque sean
"cancelado" o "denegado").

Los turnos de las rutinas programadas usan el dueño :data:`SCHEDULER`: cualquier
interfaz conectada puede autorizar o detener esos turnos.
"""

from __future__ import annotations

import asyncio
import logging
import uuid
from collections.abc import Awaitable, Callable
from dataclasses import dataclass, field
from typing import Any

from ..credentials import CredentialStore
from ..security.policy import Decision, Policy
from ..storage.repos import AuditRepo, ConversationRepo, RuntimeSettings, SettingsRepo, UsageRepo
from ..tools.base import Risk, ToolRegistry, ToolResult
from .llm import WEB_FETCH_TOOL, WEB_SEARCH_TOOL, LLMError, LLMProvider, ToolUse, TurnResult
from .prompts import build_system_prompt

log = logging.getLogger(__name__)

Emit = Callable[[dict[str, Any]], Awaitable[None]]
ProviderFactory = Callable[[RuntimeSettings, str | None], LLMProvider]
# Devuelve bloques de texto extra para el mensaje del usuario (fecha, recuerdos...).
ContextProvider = Callable[[str, RuntimeSettings], list[dict[str, Any]]]

MAX_JSON_RETRIES = 2
SCHEDULER = object()  # dueño de los turnos de rutinas programadas


@dataclass
class TurnOutcome:
    status: str = "done"  # done | error | cancelled | refused
    conversation_id: str | None = None
    text: str = ""
    error: str = ""
    sources: list[dict[str, str]] = field(default_factory=list)


@dataclass
class _PendingConfirmation:
    future: asyncio.Future[bool]
    owner: object


class Coordinator:
    def __init__(
        self,
        *,
        conversations: ConversationRepo,
        audit: AuditRepo,
        usage: UsageRepo,
        settings: SettingsRepo,
        registry: ToolRegistry,
        credentials: CredentialStore,
        provider_factory: ProviderFactory,
        context_provider: ContextProvider | None = None,
        confirmation_timeout_s: float = 120,
        max_tool_rounds: int = 20,
    ) -> None:
        self.conversations = conversations
        self.audit = audit
        self.usage = usage
        self.settings = settings
        self.registry = registry
        self.credentials = credentials
        self.provider_factory = provider_factory
        self.context_provider = context_provider
        self.confirmation_timeout_s = confirmation_timeout_s
        self.max_tool_rounds = max_tool_rounds
        self._task: asyncio.Task | None = None
        self._owner: object | None = None
        self._pending: dict[str, _PendingConfirmation] = {}
        self.state = "idle"

    # ------------------------------------------------------------------ API pública

    @property
    def busy(self) -> bool:
        return self._task is not None and not self._task.done()

    @property
    def background(self) -> bool:
        return self.busy and self._owner is SCHEDULER

    def start_turn(
        self, *, owner: object, conversation_id: str | None, text: str, emit: Emit, title: str | None = None,
        note: str | None = None,
    ) -> asyncio.Task[TurnOutcome]:
        """Inicia un turno. ``note`` es contexto para Claude que no se muestra como texto del usuario."""
        if self.busy:
            raise RuntimeError("busy")
        self._owner = owner
        self._task = asyncio.create_task(self._run_turn(conversation_id, text, emit, title, note))
        return self._task

    def _may_control(self, owner: object, turn_owner: object) -> bool:
        return owner is turn_owner or turn_owner is SCHEDULER

    def resolve_confirmation(self, owner: object, request_id: str, approved: bool) -> bool:
        pending = self._pending.get(request_id)
        if pending is None or not self._may_control(owner, pending.owner) or pending.future.done():
            return False
        pending.future.set_result(bool(approved))
        return True

    def stop(self, owner: object | None = None) -> bool:
        """Parada inmediata del turno en curso. ``owner=None`` detiene cualquier turno."""
        if not self.busy or (owner is not None and not self._may_control(owner, self._owner)):
            return False
        for pending in self._pending.values():
            if not pending.future.done():
                pending.future.set_result(False)
        assert self._task is not None
        self._task.cancel()
        return True

    def owned_by(self, owner: object) -> bool:
        return self.busy and self._owner is owner

    # ------------------------------------------------------------------ turno

    async def _set_state(self, emit: Emit, state: str) -> None:
        self.state = state
        await _safe(emit, {"type": "status", "state": state})

    def _server_tools(self, settings: RuntimeSettings) -> list[dict[str, Any]]:
        if not settings.agents_enabled.get("research"):
            return []
        return [t for t in (WEB_SEARCH_TOOL, WEB_FETCH_TOOL) if t["name"] not in settings.blocklist]

    async def _run_turn(
        self, conversation_id: str | None, text: str, emit: Emit, title: str | None, note: str | None = None
    ) -> TurnOutcome:
        outcome = TurnOutcome()
        conv_id: str | None = None
        pending_assistant: TurnResult | None = None
        pending_results: list[dict[str, Any]] = []
        try:
            settings = self.settings.load()
            policy = Policy(settings)

            if conversation_id and self.conversations.exists(conversation_id):
                conv_id = conversation_id
            else:
                conv_id = self.conversations.create(title or text)
                conv_title = (self.conversations.get(conv_id) or {}).get("title", "")
                await _safe(emit, {"type": "conversation", "conversation_id": conv_id, "title": conv_title})
            outcome.conversation_id = conv_id

            user_content: list[dict[str, Any]] = [{"type": "text", "text": text}]
            if note:
                user_content.append({"type": "text", "text": note})
            if self.context_provider is not None:
                try:
                    # Puede cargar el modelo de embeddings: fuera del bucle de eventos.
                    user_content.extend(await asyncio.to_thread(self.context_provider, text, settings))
                except Exception:  # el contexto es una ayuda: nunca bloquea el turno
                    log.exception("No se pudo preparar el contexto del turno")
            self.conversations.add_message(conv_id, "user", user_content, text)
            await self._set_state(emit, "thinking")

            provider = self.provider_factory(settings, self.credentials.get_anthropic_key())
            system = build_system_prompt(settings, self.registry.agents_with_tools() | {"research"})
            tools = [t.api_definition() for t in self.registry.all() if policy.offered(t)]
            server_tools = self._server_tools(settings)
            messages = self.conversations.history(conv_id)

            async def on_text(chunk: str) -> None:
                await _safe(emit, {"type": "assistant_delta", "conversation_id": conv_id, "text": chunk})

            reported: set[str] = set()

            async def on_server_call(call: dict[str, Any]) -> None:
                await self._report_server_call(call, conv_id, emit, reported)

            json_retries = 0
            rounds = 0
            texts: list[str] = []
            while True:
                await self._set_state(emit, "thinking")
                try:
                    result = await provider.stream_turn(
                        system=system, messages=messages, tools=tools, on_text=on_text, server_tools=server_tools,
                        on_server_call=on_server_call,
                    )
                except LLMError as exc:
                    if exc.code == "invalid_tool_json" and json_retries < MAX_JSON_RETRIES:
                        json_retries += 1
                        continue
                    raise
                json_retries = 0
                self.usage.record(conv_id, result.model, result.usage)
                for call in result.server_calls:  # las que no se informaron durante el streaming
                    await self._report_server_call(call, conv_id, emit, reported)
                outcome.sources.extend(s for s in result.sources if s not in outcome.sources)
                if result.text:
                    texts.append(result.text)

                if result.stop_reason == "refusal":
                    outcome.status, outcome.error = "refused", "Claude no puede ayudar con esa petición."
                    await _safe(emit, {"type": "error", "code": "refusal", "message": outcome.error})
                    break

                if result.stop_reason == "pause_turn":
                    self._persist_assistant(conv_id, result)
                    messages.append({"role": "assistant", "content": result.content})
                    continue

                if not result.tool_uses:
                    self._persist_assistant(conv_id, result)
                    await _safe(emit, {"type": "assistant_done", "conversation_id": conv_id,
                                       "stop_reason": result.stop_reason, "usage": result.usage,
                                       "sources": outcome.sources})
                    break

                rounds += 1
                pending_assistant, pending_results = result, []
                truncated = result.stop_reason == "max_tokens"
                for call in result.tool_uses:
                    if truncated:
                        res = ToolResult.error("La entrada de la herramienta quedó truncada; no se ejecutó.")
                    elif rounds > self.max_tool_rounds:
                        res = ToolResult.error("Se alcanzó el máximo de acciones por turno; no se ejecutó.")
                    else:
                        res = await self._execute(call, conv_id, policy, emit)
                    pending_results.append(_tool_result_block(call.id, res))

                self._persist_round(conv_id, pending_assistant, pending_results)
                messages.append({"role": "assistant", "content": pending_assistant.content})
                messages.append({"role": "user", "content": pending_results})
                pending_assistant, pending_results = None, []

                if rounds > self.max_tool_rounds:
                    outcome.status, outcome.error = "error", "Demasiadas acciones en un solo turno."
                    await _safe(emit, {"type": "error", "code": "max_rounds",
                                       "message": "Detuve la tarea: demasiadas acciones en un solo turno."})
                    break
            outcome.text = "\n\n".join(texts).strip()

        except asyncio.CancelledError:
            if pending_assistant is not None and conv_id is not None:
                done = {b["tool_use_id"] for b in pending_results}
                for call in pending_assistant.tool_uses:
                    if call.id not in done:
                        pending_results.append(
                            _tool_result_block(call.id, ToolResult.error("Cancelado por el usuario."))
                        )
                self._persist_round(conv_id, pending_assistant, pending_results)
            self.audit.record("stop", conversation_id=conv_id, reason="Detenido por el usuario")
            outcome.status, outcome.error = "cancelled", "Detenido."
            await _safe(emit, {"type": "error", "code": "cancelled", "message": "Detenido."})
        except LLMError as exc:
            outcome.status, outcome.error = "error", exc.message
            await _safe(emit, {"type": "error", "code": exc.code, "message": exc.message})
        except Exception:
            log.exception("Fallo inesperado en el turno")
            outcome.status, outcome.error = "error", "Error interno del núcleo."
            await _safe(emit, {"type": "error", "code": "internal",
                               "message": "Error interno del núcleo. Revisa el registro del sistema."})
        finally:
            for request_id in list(self._pending):
                self._pending.pop(request_id, None)
            await self._set_state(emit, "idle")
        return outcome

    async def _report_server_call(self, call: dict[str, Any], conv_id: str, emit: Emit, reported: set[str]) -> None:
        """Las búsquedas web las ejecuta el servidor de Anthropic: se muestran y auditan igual (una vez)."""
        if call["id"] in reported:
            return
        reported.add(call["id"])
        ok = bool(call["ok"])
        self.audit.record("tool_call", conversation_id=conv_id, tool=call["tool"], agent="research",
                          input=call["input"], decision="allowed", reason="Investigación web (servidor)",
                          ok=ok, result_summary=call["summary"])
        await _safe(emit, {"type": "tool_call", "call_id": call["id"], "tool": call["tool"], "agent": "research",
                           "input": call["input"], "decision": "allowed", "reason": "Investigación web"})
        await _safe(emit, {"type": "tool_result", "call_id": call["id"], "ok": ok, "summary": call["summary"],
                           "sources": call["sources"][:8]})

    # ------------------------------------------------------------------ herramientas

    async def _execute(self, call: ToolUse, conv_id: str, policy: Policy, emit: Emit) -> ToolResult:
        tool = self.registry.get(call.name)
        call_event: dict[str, Any] = {"type": "tool_call", "call_id": call.id, "tool": call.name,
                                      "agent": tool.agent if tool else None, "input": call.input}

        async def finish(res: ToolResult) -> ToolResult:
            event = {"type": "tool_result", "call_id": call.id, "ok": res.ok, "summary": res.summary}
            if res.preview:
                event["preview"] = res.preview
            await _safe(emit, event)
            return res

        if tool is None:
            res = ToolResult.error(f"La herramienta {call.name} no existe.")
            self.audit.record("tool_call", conversation_id=conv_id, tool=call.name, input=call.input,
                              decision="blocked", reason="herramienta inexistente", ok=False,
                              result_summary=res.summary)
            await _safe(emit, {**call_event, "decision": "blocked", "reason": "Herramienta inexistente"})
            return await finish(res)

        invalid = tool.validate(call.input)
        if invalid:
            self.audit.record("tool_call", conversation_id=conv_id, tool=tool.name, agent=tool.agent,
                              input=call.input, decision="blocked", reason=invalid, ok=False)
            await _safe(emit, {**call_event, "decision": "blocked", "reason": invalid})
            return await finish(ToolResult.error(invalid))

        verdict = policy.evaluate(tool, call.input)
        entry = self.audit.record("tool_call", conversation_id=conv_id, tool=tool.name, agent=tool.agent,
                                  input=call.input, decision=verdict.decision.value, reason=verdict.reason)
        await _safe(emit, {**call_event, "decision": verdict.decision.value, "reason": verdict.reason})

        decision = verdict.decision.value
        if verdict.decision == Decision.CONFIRM:
            try:
                description = tool.describe_call(call.input)
            except Exception:
                description = f"{tool.name}({call.input})"
            approved = await self._confirm(tool.name, tool.agent, description, call.input, verdict.risk, emit)
            decision = "confirmed" if approved else "denied"
            if not approved:
                res = ToolResult.error("El usuario no autorizó esta acción.")
                self.audit.complete(entry, decision=decision, ok=False, result_summary=res.summary)
                return await finish(res)
        elif verdict.decision in (Decision.DENY, Decision.BLOCK):
            res = ToolResult.error(f"Acción no permitida: {verdict.reason}.")
            self.audit.complete(entry, decision=decision, ok=False, result_summary=res.summary)
            return await finish(res)

        await self._set_state(emit, "acting")
        res = await tool.run(call.input)
        self.audit.complete(entry, decision=decision, ok=res.ok, result_summary=res.summary)
        return await finish(res)

    async def _confirm(self, tool: str, agent: str, description: str, args: Any, risk: Risk, emit: Emit) -> bool:
        request_id = uuid.uuid4().hex
        future: asyncio.Future[bool] = asyncio.get_running_loop().create_future()
        self._pending[request_id] = _PendingConfirmation(future, self._owner)
        await self._set_state(emit, "waiting_confirmation")
        await _safe(emit, {"type": "confirm_request", "request_id": request_id, "tool": tool, "agent": agent,
                           "description": description, "input": args, "risk": risk.label,
                           "timeout_s": self.confirmation_timeout_s})
        try:
            return await asyncio.wait_for(future, timeout=self.confirmation_timeout_s)
        except TimeoutError:
            return False
        finally:
            self._pending.pop(request_id, None)
            await _safe(emit, {"type": "confirm_closed", "request_id": request_id})

    # ------------------------------------------------------------------ persistencia

    def _persist_assistant(self, conv_id: str, result: TurnResult) -> None:
        self.conversations.add_message(conv_id, "assistant", result.content, result.text or None)

    def _persist_round(self, conv_id: str, assistant: TurnResult, results: list[dict[str, Any]]) -> None:
        self._persist_assistant(conv_id, assistant)
        self.conversations.add_message(conv_id, "user", _without_images(results), None)


IMAGE_NOT_KEPT = "[Imagen no guardada: las capturas sólo se usan durante el turno en que se tomaron.]"


def _without_images(results: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """Las capturas no se escriben en disco: en el historial queda un aviso en su lugar."""
    clean: list[dict[str, Any]] = []
    for block in results:
        content = block.get("content")
        if isinstance(content, list) and any(c.get("type") == "image" for c in content):
            content = [c for c in content if c.get("type") != "image"] + [{"type": "text", "text": IMAGE_NOT_KEPT}]
            block = {**block, "content": content}
        clean.append(block)
    return clean


def _tool_result_block(tool_use_id: str, res: ToolResult) -> dict[str, Any]:
    content: Any = res.content
    if res.images:
        content = [{"type": "text", "text": res.content}] + [
            {"type": "image", "source": {"type": "base64", "media_type": img["media_type"], "data": img["data"]}}
            for img in res.images
        ]
    block: dict[str, Any] = {"type": "tool_result", "tool_use_id": tool_use_id, "content": content}
    if not res.ok:
        block["is_error"] = True
    return block


async def _safe(emit: Emit, event: dict[str, Any]) -> None:
    """La interfaz puede haberse desconectado: emitir nunca rompe el turno."""
    try:
        await emit(event)
    except Exception:  # noqa: BLE001
        log.debug("No se pudo emitir %s", event.get("type"))
