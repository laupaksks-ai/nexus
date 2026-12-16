from __future__ import annotations

import asyncio
import base64
import io
import json

from PIL import Image

from jarvis_core.config import Config
from jarvis_core.security.policy import Decision, Policy
from jarvis_core.services import Services
from jarvis_core.storage.db import Database
from jarvis_core.tools.base import ToolRegistry
from jarvis_core.brain.coordinator import IMAGE_NOT_KEPT
from jarvis_core.tools.vision import encode_image, register

from .conftest import TOKEN, ScriptedProvider, collect_until, text_turn, tool_turn


def test_encode_downscales_and_maps_coordinates():
    enc = encode_image(Image.new("RGB", (3136, 1764), (10, 20, 30)), 1568)
    assert enc["original_size"] == [3136, 1764] and enc["image_size"] == [1568, 882] and enc["scale"] == 2.0
    img = Image.open(io.BytesIO(base64.b64decode(enc["data"])))
    assert img.format == "JPEG" and img.size == (1568, 882)
    assert enc["preview"].startswith("data:image/jpeg;base64,")
    small = encode_image(Image.new("RGBA", (800, 600), (0, 0, 0, 0)), 1568)  # no agranda; aplana transparencia
    assert small["scale"] == 1.0 and small["image_size"] == [800, 600]


def make(tmp_path, grabber):
    cfg = Config(config_dir=tmp_path / "cfg", data_dir=tmp_path / "data")
    services = Services.create(cfg, Database(":memory:"), embedder=None)
    services.settings.update({"allowed_roots": [str(tmp_path / "home")]})
    reg = ToolRegistry()
    register(reg, services, grabber=grabber)
    return reg, services


def test_capture_screen_result_has_image_preview_and_mapping(tmp_path):
    reg, _ = make(tmp_path, lambda region, monitor=1: (Image.new("RGB", (2560, 1440)), {"offset": [-2560, 0], "screens": 2}))
    res = asyncio.run(reg.get("capture_screen").run({"screen": 2}))
    meta = json.loads(res.content)
    assert res.ok and len(res.images) == 1 and res.preview
    assert meta["scale"] == round(2560 / 1568, 4)
    assert "x_pantalla = -2560 + x" in meta["click_mapping"]


def test_capture_errors_are_reported(tmp_path):
    def broken(region, monitor=1):
        raise RuntimeError("no hay pantalla")

    reg, _ = make(tmp_path, broken)
    res = asyncio.run(reg.get("capture_screen").run({}))
    assert not res.ok and "no hay pantalla" in res.content and not res.images


def test_analyze_image_file_respects_guard(tmp_path):
    home = tmp_path / "home"
    home.mkdir()
    Image.new("RGB", (100, 50), (255, 0, 0)).save(home / "foto.png")
    (home / "nota.txt").write_text("x")
    reg, services = make(tmp_path, None)
    res = asyncio.run(reg.get("analyze_image_file").run({"path": str(home / "foto.png")}))
    assert res.ok and json.loads(res.content)["original_size"] == [100, 50]
    assert not asyncio.run(reg.get("analyze_image_file").run({"path": str(home / "nota.txt")})).ok
    pol = Policy(services.settings.load())
    assert pol.evaluate(reg.get("analyze_image_file"), {"path": str(tmp_path / "fuera.png")}).decision == Decision.BLOCK


def test_capture_asks_permission_by_default_even_at_level_1(tmp_path):
    reg, services = make(tmp_path, None)
    pol = Policy(services.settings.load())
    assert pol.offered(reg.get("capture_screen"))
    assert pol.evaluate(reg.get("capture_screen"), {}).decision == Decision.CONFIRM
    pol = Policy(services.settings.update({"confirmlist": []}))
    assert pol.evaluate(reg.get("capture_screen"), {}).decision == Decision.ALLOW


def test_screenshot_reaches_claude_and_ui(make_client, monkeypatch):
    monkeypatch.setattr("jarvis_core.tools.vision.grab",
                        lambda region=None, monitor=1: (Image.new("RGB", (1920, 1080), (0, 90, 200)), {"offset": [0, 0], "screens": 1}))
    provider = ScriptedProvider([tool_turn(("v1", "capture_screen", {})), text_turn("Veo un fondo azul."),
                                 text_turn("Ya no tengo la captura.")])
    client = make_client(provider)
    with client.websocket_connect(f"/ws?token={TOKEN}") as ws:
        ws.receive_json()
        ws.send_json({"type": "user_message", "text": "¿Qué hay en mi pantalla?"})
        req = next(e for e in collect_until(ws, {"confirm_request"}) if e["type"] == "confirm_request")
        assert req["tool"] == "capture_screen"
        ws.send_json({"type": "confirm_response", "request_id": req["request_id"], "approved": True})
        events = collect_until(ws, {"assistant_done"})
        ws.send_json({"type": "user_message", "text": "¿Y ahora?", "conversation_id": events[-1]["conversation_id"]})
        collect_until(ws, {"assistant_done"})
    result = next(e for e in events if e["type"] == "tool_result")
    assert result["ok"] and result["preview"].startswith("data:image/jpeg")
    block = provider.calls[1]["messages"][-1]["content"][0]
    assert block["type"] == "tool_result"
    assert [c["type"] for c in block["content"]] == ["text", "image"]
    assert block["content"][1]["source"]["media_type"] == "image/jpeg"

    # La captura no se guarda: en el turno siguiente el historial (leído de SQLite) sólo tiene el aviso.
    later = provider.calls[2]["messages"]
    assert '"type": "image"' not in json.dumps(later)
    stored = next(m for m in later if m["role"] == "user" and isinstance(m["content"], list)
                  and m["content"][0].get("type") == "tool_result")
    assert stored["content"][0]["content"][-1]["text"] == IMAGE_NOT_KEPT
