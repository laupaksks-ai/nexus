from __future__ import annotations

from collections.abc import Callable
from typing import Any

import keyring.backend
import pytest
from fastapi.testclient import TestClient

from jarvis_core.brain.llm import LLMError, ToolUse, TurnResult
from jarvis_core.config import Config
from jarvis_core.credentials import CredentialStore
from jarvis_core.server import create_app
from jarvis_core.storage.db import Database

TOKEN = "t" * 32


class MemoryKeyring(keyring.backend.KeyringBackend):
    """Almacén seguro simulado para pruebas (equivalente al de Windows)."""

    priority = 10  # type: ignore[assignment]

    def __init__(self) -> None:
        super().__init__()
        self.data: dict[tuple[str, str], str] = {}

    def get_password(self, service, username):
        return self.data.get((service, username))

    def set_password(self, service, username, password):
        self.data[(service, username)] = password

    def delete_password(self, service, username):
        import keyring.errors

        if (service, username) not in self.data:
            raise keyring.errors.PasswordDeleteError("no existe")
        del self.data[(service, username)]


def text_turn(text: str) -> TurnResult:
    return TurnResult([{"type": "text", "text": text}], "end_turn", "claude-opus-5-5", text,
                      [], {"input_tokens": 10, "output_tokens": 5})


def tool_turn(*calls: tuple[str, str, Any], text: str = "") -> TurnResult:
    content: list[dict] = [{"type": "text", "text": text}] if text else []
    uses = []
    for call_id, name, args in calls:
        content.append({"type": "tool_use", "id": call_id, "name": name, "input": args})
        uses.append(ToolUse(call_id, name, args))
    return TurnResult(content, "tool_use", "claude-opus-5-5", text, uses,
                      {"input_tokens": 20, "output_tokens": 8})


class ScriptedProvider:
    """Proveedor falso: devuelve respuestas guionadas y registra lo que recibió."""

    def __init__(self, script: list[TurnResult | LLMError | Callable[[], Any]]) -> None:
        self.script = list(script)
        self.calls: list[dict[str, Any]] = []

    async def stream_turn(self, *, system, messages, tools, on_text, server_tools=None, on_server_call=None):
        self.calls.append({"system": system, "messages": [dict(m) for m in messages],
                           "tools": [t["name"] for t in tools], "server_tools": [t["name"] for t in (server_tools or [])]})
        step = self.script.pop(0)
        if callable(step) and not isinstance(step, TurnResult):
            step = await step()
        if isinstance(step, LLMError):
            raise step
        if on_server_call is not None:  # como la API: las búsquedas terminan antes del texto
            for call in step.server_calls[:1]:
                await on_server_call(call)
        for word in step.text.split(" "):
            if word:
                await on_text(word + " ")
        return step


@pytest.fixture
def config(tmp_path) -> Config:
    return Config(config_dir=tmp_path, data_dir=tmp_path, confirmation_timeout_s=5, max_tool_rounds=3)


@pytest.fixture
def keyring_backend() -> MemoryKeyring:
    return MemoryKeyring()


@pytest.fixture
def make_client(config, keyring_backend, monkeypatch):
    monkeypatch.delenv("ANTHROPIC_API_KEY", raising=False)

    def factory(provider: ScriptedProvider | None = None, registry=None, embedder=None) -> TestClient:
        app = create_app(
            config, TOKEN,
            db=Database(":memory:"),
            credentials=CredentialStore(keyring_backend),
            provider_factory=(lambda settings, key: provider) if provider else None,
            registry=registry,
            embedder=embedder,
        )
        client = TestClient(app)
        client.headers["Authorization"] = f"Bearer {TOKEN}"
        return client

    return factory


def collect_until(ws, stop_types: set[str], limit: int = 200) -> list[dict]:
    events = []
    for _ in range(limit):
        ev = ws.receive_json()
        events.append(ev)
        if ev["type"] in stop_types:
            return events
    raise AssertionError(f"no llegó {stop_types}: {[e['type'] for e in events]}")
