import asyncio
from types import SimpleNamespace

import anthropic
import httpx
import pytest
from anthropic.types.beta import BetaMessage

from jarvis_core.brain.llm import FALLBACK_BETA, ClaudeProvider, LLMError


def make_message():
    return BetaMessage.model_validate({
        "id": "msg_1", "type": "message", "role": "assistant", "model": "claude-opus-5-5",
        "stop_reason": "tool_use", "stop_sequence": None,
        "content": [
            {"type": "text", "text": "Reviso el sistema."},
            {"type": "tool_use", "id": "tu_1", "name": "get_system_status", "input": {}},
        ],
        "usage": {"input_tokens": 12, "output_tokens": 7, "cache_read_input_tokens": 3},
    })


class FakeStream:
    def __init__(self, events, final, error=None):
        self.events, self.final, self.error = events, final, error

    async def __aenter__(self):
        if self.error:
            raise self.error
        return self

    async def __aexit__(self, *exc):
        return False

    def __aiter__(self):
        async def gen():
            for e in self.events:
                yield e
        return gen()

    async def get_final_message(self):
        return self.final


def provider_with(stream, captured):
    p = ClaudeProvider(api_key="sk-test", model="claude-opus-5-5", effort="medium")

    def fake_stream(**kwargs):
        captured.update(kwargs)
        return stream

    p._client = SimpleNamespace(beta=SimpleNamespace(messages=SimpleNamespace(stream=fake_stream)))
    return p


def test_request_shape_and_result():
    captured, texts = {}, []
    stream = FakeStream([SimpleNamespace(type="text", text="Reviso "), SimpleNamespace(type="text", text="el sistema.")],
                        make_message())

    async def on_text(t):
        texts.append(t)

    result = asyncio.run(provider_with(stream, captured).stream_turn(
        system="s", messages=[{"role": "user", "content": "hola"}],
        tools=[{"name": "get_system_status"}], on_text=on_text))

    assert captured["fallbacks"] == "default" and captured["betas"] == [FALLBACK_BETA]
    assert captured["output_config"] == {"effort": "medium"} and "thinking" not in captured
    assert texts == ["Reviso ", "el sistema."]
    assert result.tool_uses[0].name == "get_system_status"
    assert result.content[1] == {"type": "tool_use", "id": "tu_1", "name": "get_system_status", "input": {}}
    assert result.usage["cache_read_input_tokens"] == 3


@pytest.mark.parametrize("exc,code", [
    (anthropic.AuthenticationError("x", response=httpx.Response(401, request=httpx.Request("POST", "http://a")), body=None), "auth"),
    (anthropic.RateLimitError("x", response=httpx.Response(429, request=httpx.Request("POST", "http://a")), body=None), "rate_limit"),
    (anthropic.APIConnectionError(request=httpx.Request("POST", "http://a")), "network"),
])
def test_errors_are_mapped(exc, code):
    async def noop(_):
        pass

    with pytest.raises(LLMError) as info:
        asyncio.run(provider_with(FakeStream([], None, exc), {}).stream_turn(
            system="s", messages=[], tools=[], on_text=noop))
    assert info.value.code == code


def test_no_fallback_for_models_without_it():
    captured = {}
    p = provider_with(FakeStream([], make_message()), captured)
    p.model = "claude-haiku-5-5"

    async def noop(_):
        pass

    asyncio.run(p.stream_turn(system="s", messages=[], tools=[], on_text=noop))
    assert "fallbacks" not in captured and "tools" not in captured


def test_missing_credentials_is_not_configured(monkeypatch, tmp_path):
    for var in ("ANTHROPIC_API_KEY", "ANTHROPIC_AUTH_TOKEN", "ANTHROPIC_PROFILE"):
        monkeypatch.delenv(var, raising=False)
    monkeypatch.setenv("HOME", str(tmp_path))
    monkeypatch.setenv("ANTHROPIC_CONFIG_DIR", str(tmp_path))

    async def noop(_):
        pass

    with pytest.raises(LLMError) as info:
        p = ClaudeProvider(api_key=None, model="claude-opus-5-5", effort="low")
        asyncio.run(p.stream_turn(system="s", messages=[{"role": "user", "content": "x"}], tools=[], on_text=noop))
    assert info.value.code == "not_configured"


def test_server_calls_reported_during_stream_and_failures_stay_failures():
    msg = BetaMessage.model_validate({
        "id": "msg_2", "type": "message", "role": "assistant", "model": "claude-opus-5-5",
        "stop_reason": "end_turn", "stop_sequence": None,
        "content": [
            {"type": "server_tool_use", "id": "srv_1", "name": "web_search", "input": {"query": "dólar hoy"}},
            {"type": "web_search_tool_result", "tool_use_id": "srv_1",
             "content": {"type": "web_search_tool_result_error", "error_code": "max_uses_exceeded"}},
            {"type": "text", "text": "No pude buscar."},
        ],
        "usage": {"input_tokens": 5, "output_tokens": 3},
    })
    stream = FakeStream([
        SimpleNamespace(type="content_block_stop", content_block=msg.content[0]),
        SimpleNamespace(type="content_block_stop", content_block=msg.content[1]),
        SimpleNamespace(type="text", text="No pude buscar."),
    ], msg)
    stream.current_message_snapshot = msg
    order = []

    async def on_text(t):
        order.append(("text", t))

    async def on_call(c):
        order.append(("call", c["id"], c["ok"], c["summary"]))

    result = asyncio.run(provider_with(stream, {}).stream_turn(
        system="s", messages=[], tools=[], on_text=on_text, on_server_call=on_call))
    assert order == [("call", "srv_1", False, "Búsqueda fallida (max_uses_exceeded)"), ("text", "No pude buscar.")]
    assert result.server_calls[0]["ok"] is False


def test_coordinator_reports_each_server_call_once(make_client):
    from jarvis_core.brain.llm import TurnResult

    from .conftest import TOKEN, ScriptedProvider, collect_until

    src = [{"url": "https://example.org/a", "title": "A"}]
    call = {"id": "s1", "tool": "web_search", "input": {"query": "q"}, "ok": True, "summary": "1 resultados",
            "sources": src}
    turn = TurnResult([{"type": "text", "text": "Según A, sí."}], "end_turn", "claude-opus-5-5", "Según A, sí.", [],
                      {"input_tokens": 1, "output_tokens": 1}, server_calls=[call], sources=src)
    client = make_client(ScriptedProvider([turn]))
    with client.websocket_connect(f"/ws?token={TOKEN}") as ws:
        ws.receive_json()
        ws.send_json({"type": "user_message", "text": "¿es cierto?"})
        events = collect_until(ws, {"assistant_done"})
    kinds = [e["type"] for e in events if e["type"] in ("tool_call", "assistant_delta")]
    assert kinds[0] == "tool_call" and kinds.count("tool_call") == 1  # antes del texto, sin duplicar
    assert events[-1]["sources"] == src
    audit = [e for e in client.get("/api/audit").json()["entries"] if e["tool"] == "web_search"]
    assert len(audit) == 1
