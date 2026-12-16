"""Servidor local del núcleo: REST + WebSocket (ver ``docs/PROTOCOL.md``).

Sólo escucha en 127.0.0.1 y exige el token de sesión en todas las rutas salvo
``/api/health``.
"""

from __future__ import annotations

import asyncio
import hmac
import logging
from contextlib import asynccontextmanager
from typing import Any

from fastapi import Depends, FastAPI, Header, HTTPException, Query, Request, WebSocket, WebSocketDisconnect
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel

from . import PROTOCOL_VERSION, __version__
from .automation import RoutineError, ScheduleError
from .automation.scheduler import Scheduler
from .business import BusinessError, period_range
from .brain.coordinator import Coordinator, ProviderFactory
from .brain.llm import ClaudeProvider, LLMError
from .config import Config
from .credentials import CredentialStore, CredentialStoreError
from .memory.context import make_context_provider
from .memory.store import CATEGORIES, MemoryValidationError
from .security.secrets_guard import SecretRejected
from .services import Services
from .storage.db import Database
from .storage.repos import RuntimeSettings
from .tools import AGENTS, build_registry
from .tools.base import ToolRegistry
from .tools.system import system_snapshot
from .voice.stt import STTError

log = logging.getLogger(__name__)

MAX_MESSAGE_CHARS = 20_000


def default_provider_factory(settings: RuntimeSettings, api_key: str | None) -> ClaudeProvider:
    return ClaudeProvider(api_key=api_key, model=settings.model, effort=settings.effort)


class ApiKeyBody(BaseModel):
    api_key: str


class Hub:
    """Conexiones WebSocket abiertas: para avisos que no pertenecen a un turno propio
    (rutinas en segundo plano, cambios de datos, notificaciones)."""

    def __init__(self) -> None:
        self._clients: dict[object, Any] = {}

    def add(self, owner: object, emit: Any) -> None:
        self._clients[owner] = emit

    def remove(self, owner: object) -> None:
        self._clients.pop(owner, None)

    @property
    def connected(self) -> int:
        return len(self._clients)

    async def broadcast(self, event: dict[str, Any], *, exclude: object | None = None) -> None:
        for owner, emit in list(self._clients.items()):
            if owner is exclude:
                continue
            try:
                await emit(event)
            except Exception:  # noqa: BLE001 — una interfaz caída no afecta a las demás
                log.debug("No se pudo avisar a una conexión")


def _bad_request(exc: Exception) -> HTTPException:
    return HTTPException(422, str(exc))


_DATA_ERRORS = (MemoryValidationError, SecretRejected)


def create_app(
    config: Config,
    token: str,
    *,
    db: Database | None = None,
    credentials: CredentialStore | None = None,
    provider_factory: ProviderFactory | None = None,
    registry: ToolRegistry | None = None,
    services: Services | None = None,
    embedder: Any = "default",
) -> FastAPI:
    if len(token) < 16:
        raise ValueError("El token de sesión debe tener al menos 16 caracteres")

    services = services or Services.create(config, db, embedder=embedder)
    credentials = credentials or CredentialStore()
    registry = registry or build_registry(services)
    provider_factory = provider_factory or default_provider_factory
    conversations, audit, usage, settings_repo = (
        services.conversations, services.audit, services.usage, services.settings)
    memory = services.memory
    hub = Hub()
    coordinator = Coordinator(
        conversations=conversations, audit=audit, usage=usage, settings=settings_repo,
        registry=registry, credentials=credentials, provider_factory=provider_factory,
        context_provider=make_context_provider(memory),
        confirmation_timeout_s=config.confirmation_timeout_s, max_tool_rounds=config.max_tool_rounds,
    )
    background: set[asyncio.Task] = set()
    routines = services.routines
    scheduler = Scheduler(routines, coordinator, hub.broadcast, poll_s=config.scheduler_poll_s)

    async def maintenance() -> None:
        """Embeddings pendientes al arrancar y liberación del modelo si no se usa."""
        try:
            await asyncio.to_thread(memory.embed_missing)
            while True:
                await asyncio.sleep(60)
                unload = getattr(memory.embedder, "maybe_unload", None)
                if unload is not None:
                    await asyncio.to_thread(unload)
                await asyncio.to_thread(services.stt.maybe_unload)
        except asyncio.CancelledError:
            pass
        except Exception:
            log.exception("Mantenimiento de la memoria detenido")

    @asynccontextmanager
    async def lifespan(_: FastAPI):
        background.add(asyncio.create_task(maintenance()))
        background.add(asyncio.create_task(scheduler.loop()))
        yield
        for task in background:
            task.cancel()
        coordinator.stop()

    app = FastAPI(title="JARVIS CORE", version=__version__, docs_url=None, redoc_url=None, openapi_url=None,
                  lifespan=lifespan)
    app.state.coordinator = coordinator
    app.state.services = services
    app.state.hub = hub
    app.state.scheduler = scheduler
    app.state.db = services.db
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
            "routine": scheduler.current,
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

    # ---------------------------------------------------------------- memoria

    def audited(event: str, **kw: Any) -> None:
        audit.record(event, decision="allowed", reason="Cambio desde la interfaz", **kw)

    @app.get("/api/memory", dependencies=auth)
    def memory_list(category: str | None = None, q: str | None = Query(None, max_length=500),
                    limit: int = Query(200, ge=1, le=1000)) -> dict:
        try:
            if q:
                hits = memory.search(q, limit=min(limit, 50), category=category, touch=False)
                items = [{**h.memory, "score": h.score, "semantic": h.semantic} for h in hits]
            else:
                items = memory.list(category=category, limit=limit)
        except _DATA_ERRORS as exc:
            raise _bad_request(exc) from exc
        return {"memories": items, "counts": memory.counts(), "categories": CATEGORIES, "status": memory.status()}

    @app.post("/api/memory", dependencies=auth)
    def memory_create(body: dict[str, Any]) -> dict:
        try:
            m = memory.add(str(body.get("content", "")), str(body.get("category", "")), tags=body.get("tags"),
                           importance=body.get("importance", 3), source="user", project=body.get("project") or None,
                           expires_in_days=body.get("expires_in_days"))
        except _DATA_ERRORS as exc:
            raise _bad_request(exc) from exc
        audited("memory_created", tool="memory", input={"id": m.get("id"), "category": m.get("category")})
        return m

    @app.put("/api/memory/{memory_id}", dependencies=auth)
    def memory_update(memory_id: int, body: dict[str, Any]) -> dict:
        allowed = {k: body[k] for k in ("content", "category", "tags", "importance", "project") if k in body}
        if "project" in allowed and not allowed["project"]:
            allowed["project"] = None
        try:
            m = memory.update(memory_id, **allowed)
        except _DATA_ERRORS as exc:
            raise _bad_request(exc) from exc
        audited("memory_updated", tool="memory", input={"id": memory_id, "fields": sorted(allowed)})
        return m

    @app.delete("/api/memory/{memory_id}", dependencies=auth)
    def memory_delete(memory_id: int) -> dict:
        if not memory.delete(memory_id):
            raise HTTPException(404, "Recuerdo inexistente")
        audited("memory_deleted", tool="memory", input={"id": memory_id})
        return {"deleted": True}

    @app.get("/api/projects", dependencies=auth)
    def projects_list() -> dict:
        return {"projects": memory.projects()}

    @app.post("/api/projects", dependencies=auth)
    def projects_upsert(body: dict[str, Any]) -> dict:
        try:
            p = memory.upsert_project(str(body.get("name", "")), path=body.get("path") or None,
                                      description=body.get("description"), status=body.get("status"))
        except _DATA_ERRORS as exc:
            raise _bad_request(exc) from exc
        audited("project_saved", tool="projects", input={"id": p.get("id"), "name": p.get("name")})
        return p

    @app.delete("/api/projects/{project_id}", dependencies=auth)
    def projects_delete(project_id: int) -> dict:
        if not memory.delete_project(project_id):
            raise HTTPException(404, "Proyecto inexistente")
        audited("project_deleted", tool="projects", input={"id": project_id})
        return {"deleted": True}

    @app.get("/api/tasks", dependencies=auth)
    def tasks_list(include_done: bool = False, project: str | None = None) -> dict:
        return {"tasks": memory.tasks(include_done=include_done, project=project, limit=500)}

    @app.post("/api/tasks", dependencies=auth)
    def tasks_create(body: dict[str, Any]) -> dict:
        try:
            t = memory.add_task(str(body.get("title", "")), notes=str(body.get("notes") or ""),
                                due=body.get("due") or None, priority=body.get("priority", 2),
                                project=body.get("project") or None)
        except _DATA_ERRORS as exc:
            raise _bad_request(exc) from exc
        audited("task_created", tool="tasks", input={"id": t.get("id")})
        return t

    @app.put("/api/tasks/{task_id}", dependencies=auth)
    def tasks_update(task_id: int, body: dict[str, Any]) -> dict:
        allowed = {k: body[k] for k in ("title", "notes", "due", "priority", "project", "done") if k in body}
        for k in ("due", "project"):
            if k in allowed and not allowed[k]:
                allowed[k] = None
        try:
            t = memory.update_task(task_id, **allowed)
        except _DATA_ERRORS as exc:
            raise _bad_request(exc) from exc
        audited("task_updated", tool="tasks", input={"id": task_id, "fields": sorted(allowed)})
        return t

    @app.delete("/api/tasks/{task_id}", dependencies=auth)
    def tasks_delete(task_id: int) -> dict:
        if not memory.delete_task(task_id):
            raise HTTPException(404, "Tarea inexistente")
        audited("task_deleted", tool="tasks", input={"id": task_id})
        return {"deleted": True}

    # ---------------------------------------------------------------- automatizaciones

    _ROUTINE_ERRORS = (RoutineError, ScheduleError, SecretRejected)

    def routine_or_404(routine_id: int) -> dict[str, Any]:
        r = routines.get(routine_id)
        if r is None:
            raise HTTPException(404, "Rutina inexistente")
        return r

    @app.get("/api/routines", dependencies=auth)
    def routines_list() -> dict:
        return {"routines": routines.list(), "running": scheduler.current}

    @app.post("/api/routines", dependencies=auth)
    def routines_create(body: dict[str, Any]) -> dict:
        try:
            r = routines.add(body.get("name", ""), body.get("prompt", ""), body.get("schedule"),
                             enabled=body.get("enabled", True) is not False, notify=body.get("notify", True) is not False)
        except _ROUTINE_ERRORS as exc:
            raise _bad_request(exc) from exc
        audited("routine_created", tool="routines", input={"id": r["id"], "name": r["name"]})
        return r

    @app.put("/api/routines/{routine_id}", dependencies=auth)
    def routines_update(routine_id: int, body: dict[str, Any]) -> dict:
        routine_or_404(routine_id)
        changes = {k: body[k] for k in ("name", "prompt", "schedule", "enabled", "notify") if k in body}
        try:
            r = routines.update(routine_id, **changes)
        except _ROUTINE_ERRORS as exc:
            raise _bad_request(exc) from exc
        audited("routine_updated", tool="routines", input={"id": routine_id, "fields": sorted(changes)})
        return r

    @app.delete("/api/routines/{routine_id}", dependencies=auth)
    def routines_delete(routine_id: int) -> dict:
        if scheduler.current and scheduler.current["routine_id"] == routine_id:
            raise HTTPException(409, "La rutina se está ejecutando: detenla primero")
        if not routines.delete(routine_id):
            raise HTTPException(404, "Rutina inexistente")
        audited("routine_deleted", tool="routines", input={"id": routine_id})
        return {"deleted": True}

    @app.post("/api/routines/{routine_id}/run", dependencies=auth)
    async def routines_run(routine_id: int) -> dict:
        r = routine_or_404(routine_id)
        try:
            scheduler.start(r, "manual")
        except RuntimeError as exc:
            raise HTTPException(409, "JARVIS está ocupado con otra tarea") from exc
        audited("routine_run", tool="routines", input={"id": routine_id})
        return {"started": True, "running": scheduler.current}

    @app.get("/api/routines/runs", dependencies=auth)
    def routines_runs(routine_id: int | None = None, limit: int = Query(50, ge=1, le=500)) -> dict:
        return {"runs": routines.runs(routine_id, limit=limit)}

    # ---------------------------------------------------------------- voz

    MAX_AUDIO_BYTES = 4 * 1024 * 1024  # ~2 min de PCM16 a 16 kHz; el núcleo acepta 60 s

    @app.get("/api/voice/status", dependencies=auth)
    def voice_status() -> dict:
        voice = settings_repo.load().voice
        return {**services.stt.status(), "model": voice.get("stt_model"), "mode": voice.get("mode")}

    @app.post("/api/voice/transcribe", dependencies=auth)
    async def voice_transcribe(request: Request, rate: int = Query(16000, ge=8000, le=48000)) -> dict:
        """Audio PCM16 mono (o WAV) → texto. El audio y el texto no se guardan ni se auditan."""
        if int(request.headers.get("content-length") or 0) > MAX_AUDIO_BYTES:
            raise HTTPException(413, "Audio demasiado grande")
        data = await request.body()
        if len(data) > MAX_AUDIO_BYTES:
            raise HTTPException(413, "Audio demasiado grande")
        settings = settings_repo.load()
        voice = settings.voice
        try:
            return await asyncio.to_thread(
                services.stt.transcribe, data, sample_rate=rate, model=voice.get("stt_model", "small"),
                language="en" if settings.language == "en" else "es", wake_word=voice.get("wake_word", "jarvis"))
        except STTError as exc:
            raise HTTPException(503 if exc.unavailable else 422, str(exc)) from exc

    # ---------------------------------------------------------------- negocio (módulo opcional)

    biz = services.business
    _BIZ_ERRORS = (BusinessError, SecretRejected)

    def business_on() -> None:
        if not settings_repo.load().agents_enabled.get("business"):
            raise HTTPException(409, "El módulo de negocio está desactivado (Configuración → Agentes)")

    biz_auth = [*auth, Depends(business_on)]

    def biz_call(fn, *args: Any, **kw: Any) -> Any:
        try:
            return fn(*args, **kw)
        except _BIZ_ERRORS as exc:
            raise _bad_request(exc) from exc

    @app.get("/api/business/summary", dependencies=biz_auth)
    def biz_summary(period: str = "month", start: str | None = Query(None, alias="from"),
                    end: str | None = Query(None, alias="to")) -> dict:
        if start or end:
            return biz_call(biz.summary, start or end, end or biz.today().isoformat())
        return biz_call(lambda: biz.summary(*period_range(period, biz.today())))

    @app.get("/api/business/transactions", dependencies=biz_auth)
    def biz_transactions(start: str | None = Query(None, alias="from"), end: str | None = Query(None, alias="to"),
                         kind: str | None = None, limit: int = Query(200, ge=1, le=2000)) -> dict:
        return {"transactions": biz_call(biz.transactions, start=start, end=end, kind=kind, limit=limit)}

    def tx_args(body: dict[str, Any]) -> tuple[tuple, dict]:
        return ((body.get("kind"), body.get("amount"), body.get("description")),
                {"category": body.get("category"), "client": body.get("client"), "repair": body.get("repair_id"),
                 "occurred_on": body.get("date")})

    @app.post("/api/business/transactions/preview", dependencies=biz_auth)
    def biz_tx_preview(body: dict[str, Any]) -> dict:
        """Valida y muestra el movimiento normalizado; la interfaz lo confirma antes de guardar."""
        a, kw = tx_args(body)
        tx = biz_call(biz.prepare_transaction, *a, **kw)
        return {"transaction": tx, "text": biz.describe_transaction(tx)}

    @app.post("/api/business/transactions", dependencies=biz_auth)
    def biz_tx_create(body: dict[str, Any]) -> dict:
        a, kw = tx_args(body)
        t = biz_call(biz.add_transaction, *a, **kw)
        audited("transaction_created", tool="business", input={"id": t["id"], "kind": t["kind"],
                                                                 "amount_cents": t["amount_cents"]})
        return t

    @app.delete("/api/business/transactions/{tx_id}", dependencies=biz_auth)
    def biz_tx_delete(tx_id: int) -> dict:
        t = biz.transaction(tx_id)
        if t is None or not biz.delete_transaction(tx_id):
            raise HTTPException(404, "Movimiento inexistente")
        audited("transaction_deleted", tool="business", input={"id": tx_id, "amount_cents": t["amount_cents"]})
        return {"deleted": True}

    @app.get("/api/business/clients", dependencies=biz_auth)
    def biz_clients(q: str = Query("", max_length=120)) -> dict:
        return {"clients": biz.clients(q)}

    @app.post("/api/business/clients", dependencies=biz_auth)
    def biz_client_save(body: dict[str, Any]) -> dict:
        c = biz_call(biz.save_client, body.get("name"), phone=body.get("phone"), email=body.get("email"),
                     notes=body.get("notes"), client_id=body.get("id"))
        audited("client_saved", tool="business", input={"id": c["id"]})
        return c

    @app.delete("/api/business/clients/{client_id}", dependencies=biz_auth)
    def biz_client_delete(client_id: int) -> dict:
        if not biz.delete_client(client_id):
            raise HTTPException(404, "Cliente inexistente")
        audited("client_deleted", tool="business", input={"id": client_id})
        return {"deleted": True}

    @app.get("/api/business/products", dependencies=biz_auth)
    def biz_products(q: str = Query("", max_length=120), low_only: bool = False) -> dict:
        return {"products": biz.products(q, low_only=low_only)}

    @app.post("/api/business/products", dependencies=biz_auth)
    def biz_product_save(body: dict[str, Any]) -> dict:
        p = biz_call(biz.save_product, body.get("name"), sku=body.get("sku"), min_stock=body.get("min_stock"),
                     cost=body.get("cost"), price=body.get("price"), stock=body.get("stock"))
        audited("product_saved", tool="business", input={"id": p["id"]})
        return p

    @app.post("/api/business/products/{product_id}/stock", dependencies=biz_auth)
    def biz_stock(product_id: int, body: dict[str, Any]) -> dict:
        p = biz_call(biz.adjust_stock, product_id, body.get("delta"), str(body.get("reason") or ""))
        audited("stock_adjusted", tool="business", input={"id": product_id, "delta": body.get("delta")})
        return p

    @app.delete("/api/business/products/{product_id}", dependencies=biz_auth)
    def biz_product_delete(product_id: int) -> dict:
        if not biz.delete_product(product_id):
            raise HTTPException(404, "Producto inexistente")
        audited("product_deleted", tool="business", input={"id": product_id})
        return {"deleted": True}

    @app.get("/api/business/repairs", dependencies=biz_auth)
    def biz_repairs(status: str | None = None, open_only: bool = False) -> dict:
        return {"repairs": biz_call(biz.repairs, status=status, open_only=open_only)}

    @app.post("/api/business/repairs", dependencies=biz_auth)
    def biz_repair_create(body: dict[str, Any]) -> dict:
        r = biz_call(biz.add_repair, body.get("device"), body.get("issue"), client=body.get("client"),
                     price=body.get("price"), notes=body.get("notes"))
        audited("repair_created", tool="business", input={"id": r["id"]})
        return r

    @app.put("/api/business/repairs/{repair_id}", dependencies=biz_auth)
    def biz_repair_update(repair_id: int, body: dict[str, Any]) -> dict:
        r = biz_call(biz.update_repair, repair_id, status=body.get("status"), price=body.get("price"),
                     notes=body.get("notes"))
        audited("repair_updated", tool="business", input={"id": repair_id, "fields": sorted(body)})
        return r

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
        hub.add(owner, emit)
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
                        running = scheduler.current
                        msg_busy = (f"Estoy ejecutando la rutina «{running['name']}»; puedes esperar o detenerla."
                                    if running else "Estoy terminando otra tarea.")
                        await emit({"type": "error", "code": "busy", "message": msg_busy})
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
            hub.remove(owner)
            # Sin interfaz nadie puede confirmar ni detener: se cancela el turno de esta conexión
            # (las rutinas en segundo plano siguen: otra interfaz puede controlarlas).
            if coordinator.owned_by(owner):
                coordinator.stop(owner)

    return app
