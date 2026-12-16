"""Servidor local del núcleo: REST + WebSocket (ver ``docs/PROTOCOL.md``).

Sólo escucha en 127.0.0.1 y exige el token de sesión en todas las rutas salvo
``/api/health``.
"""

from __future__ import annotations

import asyncio
import hmac
import logging
from typing import Any

from fastapi import Depends, FastAPI, Header, HTTPException, Query, WebSocket, WebSocketDisconnect
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel

from . import PROTOCOL_VERSION, __version__
from .brain.coordinator import Coordinator, ProviderFactory
from .brain.llm import ClaudeProvider, LLMError
from .config import Config
from .credentials import CredentialStore, CredentialStoreError
from .storage.db import Database
from .storage.repos import AuditRepo, ConversationRepo, RuntimeSettings, SettingsRepo, UsageRepo
from .tools import AGENTS, build_registry
from .tools.base import ToolRegistry
from .tools.system import system_snapshot

log = logging.getLogger(__name__)

MAX_MESSAGE_CHARS = 20_000


def default_provider_factory(settings: RuntimeSettings, api_key: str | None) -> ClaudeProvider:
    return ClaudeProvider(api_key=api_key, model=settings.model, effort=settings.effort)


class ApiKeyBody(BaseModel):
    api_key: str


def create_app(
    config: Config,
    token: str,
    *,
    db: Database | None = None,
    credentials: CredentialStore | None = None,
    provider_factory: ProviderFactory | None = None,
    registry: ToolRegistry | None = None,
) -> FastAPI:
    if len(token) < 16:
        raise ValueError("El token de sesión debe tener al menos 16 caracteres")

    db = db or Database(config.db_path)
    credentials = credentials or CredentialStore()
    registry = registry or build_registry()
    provider_factory = provider_factory or default_provider_factory
    conversations, audit, usage, settings_repo = (
        ConversationRepo(db), AuditRepo(db), UsageRepo(db), SettingsRepo(db))
    coordinator = Coordinator(
        conversations=conversations, audit=audit, usage=usage, settings=settings_repo,
        registry=registry, credentials=credentials, provider_factory=provider_factory,
        confirmation_timeout_s=config.confirmation_timeout_s, max_tool_rounds=config.max_tool_rounds,
    )

    app = FastAPI(title="JARVIS CORE", version=__version__, docs_url=None, redoc_url=None, openapi_url=None)
    app.state.coordinator = coordinator
    app.state.db = db
    app.add_middleware(
        CORSMiddleware,
        allow_origins=list(config.allowed_origins),
        allow_methods=["GET", "PUT", "POST", "DELETE"],
        allow_headers=["Authorization", "Content-Type"],
    )

    def check_token(value: str | None) -> bool:
        return value is not None and hmac.compare_digest(value.encode(), token.encode())

    def require_token(authorization: str | None = Header(default=None)) -> None:
        if not authorization or not authorization.startswith("Bearer ") or not check_token(authorization[7:]):
            raise HTTPException(status_code=401, detail="Token de sesión inválido")

    auth = [Depends(require_token)]

    def state_payload() -> dict[str, Any]:
        settings = settings_repo.load()
        with_tools = registry.agents_with_tools()
        return {
            "version": __version__,
            "llm": {"provider": "anthropic", "model": settings.model, **credentials.status().as_dict()},
            "autonomy_level": settings.autonomy_level,
            "busy": coordinator.busy,
            "status": coordinator.state,
            "agents": [
                {"id": a.id, "name": a.name, "description": a.description, "phase": a.phase,
                 "available": a.id in with_tools, "enabled": bool(settings.agents_enabled.get(a.id))}
                for a in AGENTS.values()
            ],
            "tools": [
                {"name": t.name, "agent": t.agent, "risk": t.risk.label, "description": t.description}
                for t in registry.all()
            ],
        }

    # ---------------------------------------------------------------- REST

    @app.get("/api/health")
    def health() -> dict:
        return {"status": "ok", "version": __version__, "protocol": PROTOCOL_VERSION}

    @app.get("/api/state", dependencies=auth)
    def get_state() -> dict:
        return state_payload()

    @app.get("/api/settings", dependencies=auth)
    def get_settings() -> dict:
        return settings_repo.load().as_dict()

    @app.put("/api/settings", dependencies=auth)
    def put_settings(patch: dict[str, Any]) -> dict:
        if "agents_enabled" in patch:
            unavailable = [a for a, on in (patch["agents_enabled"] or {}).items()
                           if on and a not in registry.agents_with_tools()]
            if unavailable:
                raise HTTPException(422, f"Agentes aún no disponibles: {', '.join(unavailable)}")
        try:
            new = settings_repo.update(patch)
        except (TypeError, ValueError) as exc:
            raise HTTPException(422, str(exc)) from exc
        audit.record("settings_changed", input=patch, decision="allowed", reason="Cambio desde la interfaz")
        return new.as_dict()

    @app.get("/api/models", dependencies=auth)
    async def get_models() -> dict:
        settings = settings_repo.load()
        try:
            provider = ClaudeProvider(api_key=credentials.get_anthropic_key(), model=settings.model,
                                      effort=settings.effort)
            models = await provider.list_models()
        except LLMError as exc:
            raise HTTPException(502 if exc.code in ("network", "api") else 400, exc.message) from exc
        return {"models": models}

    @app.get("/api/secrets/anthropic", dependencies=auth)
    def secret_status() -> dict:
        return credentials.status().as_dict()

    @app.put("/api/secrets/anthropic", dependencies=auth)
    def secret_set(body: ApiKeyBody) -> dict:
        try:
            credentials.set_anthropic_key(body.api_key)
        except ValueError as exc:
            raise HTTPException(422, str(exc)) from exc
        except CredentialStoreError as exc:
            raise HTTPException(409, str(exc)) from exc
        audit.record("secret_changed", tool="anthropic_api_key", decision="allowed", reason="Clave guardada")
        return credentials.status().as_dict()

    @app.delete("/api/secrets/anthropic", dependencies=auth)
    def secret_delete() -> dict:
        try:
            credentials.delete_anthropic_key()
        except CredentialStoreError as exc:
            raise HTTPException(409, str(exc)) from exc
        audit.record("secret_changed", tool="anthropic_api_key", decision="allowed", reason="Clave eliminada")
        return credentials.status().as_dict()

    @app.post("/api/secrets/anthropic/test", dependencies=auth)
    async def secret_test() -> dict:
        settings = settings_repo.load()
        try:
            provider = ClaudeProvider(api_key=credentials.get_anthropic_key(), model=settings.model,
                                      effort=settings.effort)
            models = await provider.list_models()
        except LLMError as exc:
            return {"ok": False, "code": exc.code, "message": exc.message}
        ids = {m["id"] for m in models}
        return {"ok": True, "model_available": settings.model in ids, "models": len(ids)}

    @app.get("/api/conversations", dependencies=auth)
    def list_conversations(limit: int = Query(100, ge=1, le=500)) -> dict:
        return {"conversations": conversations.list(limit)}

    @app.get("/api/conversations/{conv_id}", dependencies=auth)
    def get_conversation(conv_id: str) -> dict:
        conv = conversations.get(conv_id)
        if conv is None:
            raise HTTPException(404, "Conversación inexistente")
        return {**conv, "messages": conversations.visible_messages(conv_id)}

    @app.delete("/api/conversations/{conv_id}", dependencies=auth)
    def delete_conversation(conv_id: str) -> dict:
        if not conversations.delete(conv_id):
            raise HTTPException(404, "Conversación inexistente")
        audit.record("conversation_deleted", conversation_id=conv_id, decision="allowed")
        return {"deleted": True}

    @app.get("/api/system", dependencies=auth)
    async def get_system() -> dict:
        return await asyncio.to_thread(system_snapshot, 8)

    @app.get("/api/audit", dependencies=auth)
    def get_audit(limit: int = Query(100, ge=1, le=1000)) -> dict:
        return {"entries": audit.recent(limit)}

    @app.get("/api/usage", dependencies=auth)
    def get_usage(days: int = Query(30, ge=1, le=365)) -> dict:
        return usage.summary(days)

    # ---------------------------------------------------------------- WebSocket

    @app.websocket("/ws")
    async def ws_endpoint(ws: WebSocket, token_param: str | None = Query(default=None, alias="token")) -> None:
        if not check_token(token_param):
            await ws.close(code=4401)
            return
        await ws.accept()
        owner = object()
        send_lock = asyncio.Lock()

        async def emit(event: dict[str, Any]) -> None:
            async with send_lock:
                await ws.send_json(event)

        await emit({"type": "hello", "protocol": PROTOCOL_VERSION, "state": state_payload()})
        try:
            while True:
                msg = await ws.receive_json()
                if not isinstance(msg, dict):
                    await emit({"type": "error", "code": "bad_request", "message": "Mensaje inválido"})
                    continue
                kind = msg.get("type")
                if kind == "user_message":
                    text = str(msg.get("text", "")).strip()
                    if not text or len(text) > MAX_MESSAGE_CHARS:
                        await emit({"type": "error", "code": "bad_request", "message": "Mensaje vacío o demasiado largo"})
                        continue
                    conv = msg.get("conversation_id")
                    try:
                        coordinator.start_turn(owner=owner, conversation_id=conv if isinstance(conv, str) else None,
                                               text=text, emit=emit)
                    except RuntimeError:
                        await emit({"type": "error", "code": "busy", "message": "Estoy terminando otra tarea."})
                elif kind == "confirm_response":
                    coordinator.resolve_confirmation(owner, str(msg.get("request_id", "")), msg.get("approved") is True)
                elif kind == "stop":
                    coordinator.stop(owner)
                elif kind == "ping":
                    await emit({"type": "pong"})
                else:
                    await emit({"type": "error", "code": "bad_request", "message": f"Tipo desconocido: {kind}"})
        except WebSocketDisconnect:
            pass
        except Exception:  # JSON inválido u otro fallo de la conexión
            log.exception("Conexión WebSocket cerrada por error")
        finally:
            # Sin interfaz nadie puede confirmar ni detener: se cancela el turno de esta conexión.
            coordinator.stop(owner)

    return app
