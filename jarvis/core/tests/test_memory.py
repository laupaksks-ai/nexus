from __future__ import annotations

import asyncio
import re
import zlib
from datetime import datetime

import pytest

from jarvis_core.memory.context import build_context
from jarvis_core.memory.store import MemoryStore, MemoryValidationError, fts_query
from jarvis_core.security.policy import Decision, Policy
from jarvis_core.security.secrets_guard import SecretRejected, find_secret
from jarvis_core.services import Services
from types import SimpleNamespace
from pathlib import Path
from jarvis_core.storage.db import Database
from jarvis_core.storage.repos import RuntimeSettings
from jarvis_core.tools import build_registry

from .conftest import TOKEN, ScriptedProvider, collect_until, text_turn, tool_turn

# Embedder determinista: cada "concepto" es una dimensión; las palabras de un mismo
# concepto quedan cerca aunque no compartan letras (como haría un modelo real).
CONCEPTS = [
    {"perro", "perra", "mascota", "can", "cachorro"},
    {"café", "cafe", "bebida", "infusión", "té"},
    {"auto", "coche", "vehículo", "camioneta"},
    {"cumpleaños", "nacimiento", "nací"},
]


class ConceptEmbedder:
    name = "concept-test"

    def __init__(self) -> None:
        self.calls = 0

    def embed(self, texts):
        self.calls += 1
        out = []
        for text in texts:
            words = set(re.findall(r"\w+", text.lower()))
            vec = [1.0 if words & c else 0.0 for c in CONCEPTS] + [0.0] * 64
            # textos sin concepto conocido: dirección propia (no se parecen entre sí)
            vec[len(CONCEPTS) + zlib.crc32(text.encode()) % 64] += 0.1
            out.append(vec)
        return out


class BrokenEmbedder:
    name = "broken"

    def embed(self, texts):
        raise OSError("sin red para descargar el modelo")


@pytest.fixture
def store() -> MemoryStore:
    return MemoryStore(Database(":memory:"), ConceptEmbedder())


# ---------------------------------------------------------------- secretos


@pytest.mark.parametrize("text", [
    "mi contraseña es Gato1234",
    "password: hunter22",
    "la clave del banco es 4455",
    "el pin es 9876",
    "la contraseña del wifi es Toby2024",
    "clave de acceso: perro",
    "sk-ant-api03-abcdefghijklmnopqrstuvwxyz",
    "tarjeta 4111 1111 1111 1111",
    "ghp_abcdefghijklmnopqrstuvwxyz123456",
    "-----BEGIN RSA PRIVATE KEY-----",
])
def test_secret_guard_detects(text):
    assert find_secret(text) is not None


@pytest.mark.parametrize("text", [
    "Prefiere el café sin azúcar",
    "Su perro se llama Toby",
    "El teléfono del taller es 011 4567 8900",
    "Trabaja en el proyecto Nexus desde 2024",
    "Le gusta que le pidan su contraseña sólo en persona",  # sin valor después: no es un secreto
])
def test_secret_guard_allows_normal_facts(text):
    assert find_secret(text) is None


def test_store_refuses_secrets(store):
    with pytest.raises(SecretRejected):
        store.add("mi contraseña es Gato1234", "personal")
    m = store.add("Prefiere el café sin azúcar", "preference")
    with pytest.raises(SecretRejected):
        store.update(m["id"], content="password: hunter22")
    with pytest.raises(SecretRejected):
        store.add_task("Pagar con la tarjeta 4111 1111 1111 1111")
    assert store.get(m["id"])["content"] == "Prefiere el café sin azúcar"


# ---------------------------------------------------------------- recuerdos


def test_add_validates_and_dedupes(store):
    with pytest.raises(MemoryValidationError):
        store.add("algo", "inventada")
    with pytest.raises(MemoryValidationError):
        store.add("   ", "personal")
    with pytest.raises(MemoryValidationError):
        store.add("algo", "personal", importance=9)
    a = store.add("Vive en Rosario", "personal", tags=["Ciudad", "ciudad ", "hogar"])
    assert a["tags"] == ["ciudad", "hogar"]
    b = store.add("vive en rosario", "personal")
    assert b["duplicate"] is True and b["id"] == a["id"]
    assert store.counts() == {"personal": 1}


def test_fts_is_accent_insensitive_and_ignores_stopwords(store):
    store.add("Toma café cada mañana", "preference")
    assert fts_query("¿qué es el?") is None
    hits = store.search("cafe", semantic_min=2)  # sólo texto
    assert [h.memory["content"] for h in hits] == ["Toma café cada mañana"]
    assert hits[0].semantic is None


def test_semantic_search_finds_without_shared_words(store):
    store.add("Su perro se llama Toby", "personal")
    store.add("Maneja una camioneta blanca", "personal")
    hits = store.search("¿cómo se llama mi mascota?")
    assert hits and hits[0].memory["content"] == "Su perro se llama Toby"
    assert hits[0].semantic and hits[0].semantic > 0.9
    # sin relación: no devuelve nada (no rellena con resultados al azar)
    assert store.search("planeta Júpiter") == []


def test_search_falls_back_to_text_when_embeddings_fail():
    s = MemoryStore(Database(":memory:"), BrokenEmbedder())
    m = s.add("Toma café cada mañana", "preference")  # se guarda igual, sin vector
    assert m["id"] and s.semantic_available() is False
    assert "sin red" in s.status()["semantic_error"]
    assert [h.memory["id"] for h in s.search("café")] == [m["id"]]


def test_embed_missing_backfills(store):
    plain = MemoryStore(store.db, None)
    plain.add("Su perro se llama Toby", "personal")
    assert store.status()["embedded"] == 0
    assert store.embed_missing() == 1
    assert store.status()["embedded"] == 1
    assert store.search("mascota")[0].memory["content"] == "Su perro se llama Toby"


def test_update_reembeds_and_category_filter(store):
    m = store.add("Su perro se llama Toby", "personal")
    store.update(m["id"], content="Su auto es un Fiat", category="personal")
    assert store.search("mascota") == []
    assert store.search("vehículo")[0].memory["id"] == m["id"]
    assert store.search("vehículo", category="business") == []


def test_temporary_memories_expire(store):
    m = store.add("El código de la reserva es el de la confirmación", "temporary")
    assert m["expires_at"] is not None
    store.db.execute("UPDATE memories SET expires_at = '2000-01-01T00:00:00.000+00:00' WHERE id = ?", (m["id"],))
    assert store.list() == []
    assert store.get(m["id"]) is None


def test_projects_and_tasks(store):
    t = store.add_task("Enviar presupuesto", due="2026-03-10", priority=1, project="Nexus")
    assert t["project"] == "Nexus" and t["done"] is False
    store.add_task("Comprar repuestos", due="2026-03-05")
    store.add_task("Algún día ordenar el garaje", priority=3)
    assert [x["title"] for x in store.tasks()] == ["Comprar repuestos", "Enviar presupuesto",
                                                   "Algún día ordenar el garaje"]
    done = store.update_task(t["id"], done=True)
    assert done["done"] is True and done["completed_at"]
    assert len(store.tasks()) == 2 and len(store.tasks(include_done=True)) == 3
    with pytest.raises(MemoryValidationError):
        store.add_task("x", due="mañana")
    p = store.projects()[0]
    assert p["name"] == "Nexus" and p["open_tasks"] == 0
    store.upsert_project("nexus", status="paused", path="C:/dev/nexus")
    assert store.projects()[0]["status"] == "paused" and len(store.projects()) == 1


def test_context_block(store):
    store.add("Se llama Laura", "personal", importance=5)
    store.add("Su perro se llama Toby", "personal")
    store.add_task("Pagar la luz", due="2026-01-01")
    settings = RuntimeSettings()
    now = datetime(2026, 1, 2, 9, 30).astimezone()
    text = build_context(store, "¿le diste de comer a la mascota?", settings, now)
    assert "viernes 2026-01-02 09:30" in text
    assert "Se llama Laura" in text and "Su perro se llama Toby" in text
    assert "Pagar la luz" in text
    off = RuntimeSettings(memory_auto_recall=False)
    text = build_context(store, "¿le diste de comer a la mascota?", off, now)
    assert "Se llama Laura" in text and "Toby" not in text
    nothing = RuntimeSettings(agents_enabled={"memory": False, "productivity": False})
    text = build_context(store, "mascota", nothing, now)
    assert "Laura" not in text and "Pagar" not in text


# ---------------------------------------------------------------- herramientas y política


def tools_for(store):
    config = SimpleNamespace(data_dir=Path("no-se-usa"))  # el Transcriber es perezoso: nunca toca el disco
    services = Services.create(config=config, db=store.db, embedder=None)  # type: ignore[arg-type]
    services.memory = store
    return build_registry(services)


def test_memory_tool_risks(store):
    reg = tools_for(store)
    level2 = Policy(RuntimeSettings(autonomy_level=2))
    assert level2.evaluate(reg.get("remember"), {}).decision == Decision.ALLOW  # lista permitida por defecto
    assert level2.evaluate(reg.get("recall"), {}).decision == Decision.ALLOW
    assert level2.evaluate(reg.get("forget"), {}).decision == Decision.CONFIRM
    assert level2.evaluate(reg.get("delete_task"), {}).decision == Decision.CONFIRM
    level1 = Policy(RuntimeSettings(autonomy_level=1))
    assert level1.evaluate(reg.get("remember"), {}).decision == Decision.DENY


def test_memory_tools_roundtrip(store):
    asyncio.run(_tools_roundtrip(store))


async def _tools_roundtrip(store):
    reg = tools_for(store)
    res = await reg.get("remember").run({"content": "Prefiere reuniones por la mañana", "category": "preference"})
    assert res.ok and "guardado" in res.summary
    res = await reg.get("remember").run({"content": "mi password: abc12345", "category": "personal"})
    assert not res.ok and "secretos" in res.content
    res = await reg.get("recall").run({"query": "reuniones"})
    assert res.ok and "Prefiere reuniones" in res.content
    res = await reg.get("recall").run({"query": "planeta Júpiter"})
    assert res.ok and "No inventes" in res.content
    res = await reg.get("add_task").run({"title": "Llamar al proveedor", "due": "2026-02-01"})
    assert res.ok
    res = await reg.get("update_task").run({"id": 1, "done": True})
    assert res.ok and "completada" in res.summary
    res = await reg.get("forget").run({"id": 999})
    assert not res.ok


# ---------------------------------------------------------------- servidor


def test_memory_rest_crud(make_client):
    client = make_client()
    r = client.post("/api/memory", json={"content": "Su color favorito es el azul", "category": "preference"})
    assert r.status_code == 200
    mid = r.json()["id"]
    assert client.post("/api/memory", json={"content": "pin: 1234", "category": "personal"}).status_code == 422
    assert client.post("/api/memory", json={"content": "x", "category": "nope"}).status_code == 422
    data = client.get("/api/memory").json()
    assert data["counts"] == {"preference": 1} and data["status"]["semantic"] is False
    assert client.get("/api/memory", params={"q": "azul"}).json()["memories"][0]["id"] == mid
    r = client.put(f"/api/memory/{mid}", json={"content": "Su color favorito es el verde", "importance": 5})
    assert r.json()["importance"] == 5
    assert client.delete(f"/api/memory/{mid}").json() == {"deleted": True}
    assert client.delete(f"/api/memory/{mid}").status_code == 404
    events = [e["event"] for e in client.get("/api/audit").json()["entries"]]
    assert {"memory_created", "memory_updated", "memory_deleted"} <= set(events)


def test_tasks_and_projects_rest(make_client):
    client = make_client()
    t = client.post("/api/tasks", json={"title": "Revisar stock", "due": "2026-05-01", "project": "Taller"}).json()
    assert t["project"] == "Taller"
    assert client.put(f"/api/tasks/{t['id']}", json={"done": True}).json()["done"] is True
    assert client.get("/api/tasks").json()["tasks"] == []
    assert len(client.get("/api/tasks", params={"include_done": True}).json()["tasks"]) == 1
    projects = client.get("/api/projects").json()["projects"]
    assert projects[0]["name"] == "Taller"
    assert client.delete(f"/api/projects/{projects[0]['id']}").json() == {"deleted": True}
    assert client.get("/api/tasks", params={"include_done": True}).json()["tasks"][0]["project"] is None


def test_turn_includes_memory_context_and_remember_runs(make_client):
    provider = ScriptedProvider([
        tool_turn(("m1", "remember", {"content": "Su perro se llama Toby", "category": "personal"})),
        text_turn("Anotado."),
        text_turn("Se llama Toby."),
    ])
    client = make_client(provider, embedder=ConceptEmbedder())
    client.put("/api/settings", json={"autonomy_level": 2})
    with client.websocket_connect(f"/ws?token={TOKEN}") as ws:
        ws.receive_json()
        ws.send_json({"type": "user_message", "text": "Mi perro se llama Toby, acordate"})
        events = collect_until(ws, {"assistant_done"})
        result = next(e for e in events if e["type"] == "tool_result")
        assert result["ok"] is True  # sin diálogo: 'remember' está en la lista permitida
        conv = next(e for e in events if e["type"] == "conversation")["conversation_id"]
        ws.send_json({"type": "user_message", "conversation_id": conv, "text": "¿Cómo se llama mi mascota?"})
        collect_until(ws, {"assistant_done"})
    last_user = provider.calls[-1]["messages"][-1]
    blocks = [b["text"] for b in last_user["content"]]
    assert blocks[0] == "¿Cómo se llama mi mascota?"
    assert "<contexto_jarvis>" in blocks[1] and "Su perro se llama Toby" in blocks[1]
    # la conversación visible sólo muestra lo que escribió el usuario
    visible = client.get(f"/api/conversations/{conv}").json()["messages"]
    assert visible[-2]["display_text"] == "¿Cómo se llama mi mascota?"
