import asyncio

import pytest
from starlette.websockets import WebSocketDisconnect

from jarvis_core.brain.llm import LLMError
from jarvis_core.tools import build_registry
from jarvis_core.tools.base import Risk, Tool, ToolResult

from .conftest import TOKEN, ScriptedProvider, collect_until, text_turn, tool_turn


def ws_url():
    return f"/ws?token={TOKEN}"


def registry_with_action(executed: list):
    reg = build_registry()
    reg.register(Tool(
        name="open_app", agent="computer", description="Abre una app",
        input_schema={"type": "object", "properties": {"name": {"type": "string"}},
                      "required": ["name"], "additionalProperties": False},
        risk=Risk.ACTION,
        handler=lambda a: (executed.append(a["name"]), ToolResult(True, "abierta", f"{a['name']} abierta"))[1],
        describe=lambda a: f"Abrir {a['name']}",
    ))
    return reg


def test_health_needs_no_token_but_others_do(make_client):
    client = make_client()
    client.headers.pop("Authorization")
    assert client.get("/api/health").json()["protocol"] == 1
    assert client.get("/api/state").status_code == 401
    assert client.get("/api/state", headers={"Authorization": "Bearer wrong"}).status_code == 401


def test_ws_rejects_bad_token(make_client):
    client = make_client()
    with pytest.raises(WebSocketDisconnect):
        with client.websocket_connect("/ws?token=nope") as ws:
            ws.receive_json()


def test_conversation_streams_and_persists(make_client):
    provider = ScriptedProvider([text_turn("Buenos días. Todo en orden.")])
    client = make_client(provider)
    with client.websocket_connect(ws_url()) as ws:
        assert ws.receive_json()["type"] == "hello"
        ws.send_json({"type": "user_message", "conversation_id": None, "text": "Buenos días, JARVIS"})
        events = collect_until(ws, {"assistant_done"})
    conv = next(e for e in events if e["type"] == "conversation")
    deltas = "".join(e["text"] for e in events if e["type"] == "assistant_delta")
    assert deltas.strip() == "Buenos días. Todo en orden."
    # nivel 1 por defecto: sólo herramientas de lectura
    offered = set(provider.calls[0]["tools"])
    registry = client.app.state.coordinator.registry
    assert {"get_datetime", "get_system_status", "recall", "list_tasks", "search_files"} <= offered
    assert all(registry.get(name).risk.label == "read" for name in offered)
    assert "delete_path" not in offered and "remember" not in offered

    detail = client.get(f"/api/conversations/{conv['conversation_id']}").json()
    assert [m["role"] for m in detail["messages"]] == ["user", "assistant"]
    assert client.get("/api/usage").json()["total"]["output_tokens"] == 5


def test_read_tool_runs_and_history_continues(make_client):
    provider = ScriptedProvider([
        tool_turn(("c1", "get_datetime", {}), text="Consulto la hora."),
        text_turn("Son las diez."),
        text_turn("De nada."),
    ])
    client = make_client(provider)
    with client.websocket_connect(ws_url()) as ws:
        ws.receive_json()
        ws.send_json({"type": "user_message", "text": "¿Qué hora es?"})
        events = collect_until(ws, {"assistant_done"})
        conv_id = next(e for e in events if e["type"] == "conversation")["conversation_id"]
        call = next(e for e in events if e["type"] == "tool_call")
        result = next(e for e in events if e["type"] == "tool_result")
        assert call["decision"] == "allowed" and result["ok"] is True
        collect_until(ws, {"status"})  # idle

        ws.send_json({"type": "user_message", "conversation_id": conv_id, "text": "Gracias"})
        collect_until(ws, {"assistant_done"})

    roles = [(m["role"], m["content"][0]["type"]) for m in provider.calls[2]["messages"]]
    assert roles == [("user", "text"), ("assistant", "text"), ("user", "tool_result"),
                     ("assistant", "text"), ("user", "text")]
    audit = client.get("/api/audit").json()["entries"]
    assert any(e["tool"] == "get_datetime" and e["decision"] == "allowed" and e["ok"] for e in audit)


def test_level1_denies_actions(make_client):
    executed = []
    provider = ScriptedProvider([tool_turn(("c1", "open_app", {"name": "chrome"})), text_turn("No puedo.")])
    client = make_client(provider, registry_with_action(executed))
    client.put("/api/settings", json={"agents_enabled": {"computer": True}})
    with client.websocket_connect(ws_url()) as ws:
        ws.receive_json()
        ws.send_json({"type": "user_message", "text": "Abre Chrome"})
        events = collect_until(ws, {"assistant_done"})
    assert "open_app" not in provider.calls[0]["tools"]
    assert next(e for e in events if e["type"] == "tool_call")["decision"] == "denied"
    assert executed == []


@pytest.mark.parametrize("approve", [True, False])
def test_level2_confirmation_flow(make_client, approve):
    executed = []
    provider = ScriptedProvider([tool_turn(("c1", "open_app", {"name": "chrome"})), text_turn("Listo.")])
    client = make_client(provider, registry_with_action(executed))
    assert client.put("/api/settings", json={"autonomy_level": 2, "agents_enabled": {"computer": True}}).status_code == 200
    with client.websocket_connect(ws_url()) as ws:
        ws.receive_json()
        ws.send_json({"type": "user_message", "text": "Abre Chrome"})
        events = collect_until(ws, {"confirm_request"})
        req = events[-1]
        assert req["description"] == "Abrir chrome" and req["risk"] == "action"
        ws.send_json({"type": "confirm_response", "request_id": req["request_id"], "approved": approve})
        events = collect_until(ws, {"assistant_done"})
    result = next(e for e in events if e["type"] == "tool_result")
    assert result["ok"] is approve
    assert executed == (["chrome"] if approve else [])
    entry = next(e for e in client.get("/api/audit").json()["entries"] if e["tool"] == "open_app")
    assert entry["decision"] == ("confirmed" if approve else "denied")


def test_stop_cancels_pending_confirmation_and_keeps_history_valid(make_client):
    executed = []
    provider = ScriptedProvider([tool_turn(("c1", "open_app", {"name": "chrome"}))])
    client = make_client(provider, registry_with_action(executed))
    client.put("/api/settings", json={"autonomy_level": 2, "agents_enabled": {"computer": True}})
    with client.websocket_connect(ws_url()) as ws:
        ws.receive_json()
        ws.send_json({"type": "user_message", "text": "Abre Chrome"})
        events = collect_until(ws, {"confirm_request"})
        conv_id = next(e for e in events if e["type"] == "conversation")["conversation_id"]
        ws.send_json({"type": "stop"})
        events = collect_until(ws, {"error"})
        assert events[-1]["code"] == "cancelled"
    assert executed == []
    # El historial conserva tool_use + tool_result (válido para la API)
    from jarvis_core.storage.repos import ConversationRepo
    history = ConversationRepo(client.app.state.db).history(conv_id)
    assert [m["role"] for m in history] == ["user", "assistant", "user"]
    assert history[2]["content"][0]["is_error"] is True
    assert any(e["event"] == "stop" for e in client.get("/api/audit").json()["entries"])


def test_busy_and_llm_errors(make_client):
    gate = asyncio.Event()

    async def slow():
        await gate.wait()
        return text_turn("ok")

    provider = ScriptedProvider([LLMError("auth", "La clave de API de Claude no es válida."), slow])
    client = make_client(provider)
    with client.websocket_connect(ws_url()) as ws:
        ws.receive_json()
        ws.send_json({"type": "user_message", "text": "hola"})
        err = collect_until(ws, {"error"})[-1]
        assert err["code"] == "auth"
        collect_until(ws, {"status"})
        ws.send_json({"type": "user_message", "text": "uno"})
        collect_until(ws, {"status"})  # thinking
        ws.send_json({"type": "user_message", "text": "dos"})
        busy = collect_until(ws, {"error"})[-1]
        assert busy["code"] == "busy"
        ws.send_json({"type": "stop"})
        assert collect_until(ws, {"error"})[-1]["code"] == "cancelled"


def test_unknown_tool_and_invalid_input_are_rejected(make_client):
    provider = ScriptedProvider([
        tool_turn(("a", "format_disk", {}), ("b", "list_processes", {"limit": 9999})),
        text_turn("Entendido."),
    ])
    client = make_client(provider)
    with client.websocket_connect(ws_url()) as ws:
        ws.receive_json()
        ws.send_json({"type": "user_message", "text": "x"})
        events = collect_until(ws, {"assistant_done"})
    calls = [e for e in events if e["type"] == "tool_call"]
    assert [c["decision"] for c in calls] == ["blocked", "blocked"]
    results = provider.calls[1]["messages"][-1]["content"]
    assert all(r["is_error"] for r in results)


def test_max_rounds_stops_runaway(make_client):
    provider = ScriptedProvider([tool_turn((f"c{i}", "get_datetime", {})) for i in range(4)])
    client = make_client(provider)  # max_tool_rounds=3 en la fixture
    with client.websocket_connect(ws_url()) as ws:
        ws.receive_json()
        ws.send_json({"type": "user_message", "text": "bucle"})
        err = collect_until(ws, {"error"})[-1]
    assert err["code"] == "max_rounds"


def test_settings_and_secrets_api(make_client):
    client = make_client()
    assert client.put("/api/settings", json={"autonomy_level": 9}).status_code == 422
    assert client.put("/api/settings", json={"agents_enabled": {"business": True}}).status_code == 200
    # Un agente sin herramientas registradas no se puede habilitar.
    only_system = make_client(registry=build_registry())
    assert only_system.put("/api/settings", json={"agents_enabled": {"vision": True}}).status_code == 422
    assert client.put("/api/settings", json={"effort": "high"}).json()["effort"] == "high"

    assert client.get("/api/secrets/anthropic").json()["configured"] is False
    r = client.put("/api/secrets/anthropic", json={"api_key": "sk-ant-xyz"})
    assert r.status_code == 200 and r.json() == {"configured": True, "source": "secure_store",
                                                 "secure_store": r.json()["secure_store"]}
    assert "sk-ant-xyz" not in client.get("/api/state").text
    assert client.delete("/api/secrets/anthropic").json()["configured"] is False

    state = client.get("/api/state").json()
    agents = {a["id"]: a for a in state["agents"]}
    assert all(a["available"] for a in agents.values())
    assert agents["business"]["enabled"] is True and agents["vision"]["enabled"] is True


def test_system_endpoint(make_client):
    data = make_client().get("/api/system").json()
    assert data["memory"]["total_gb"] > 0 and isinstance(data["top_processes"], list)
