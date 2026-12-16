from __future__ import annotations

import asyncio
import json
from datetime import date

import pytest

from jarvis_core.business import BusinessError, BusinessStore, money, period_range, to_cents
from jarvis_core.security.policy import Decision, Policy
from jarvis_core.security.secrets_guard import SecretRejected
from jarvis_core.storage.db import Database
from jarvis_core.tools.base import Risk

from .conftest import TOKEN, ScriptedProvider, collect_until, text_turn, tool_turn

TODAY = date(2026, 12, 16)


@pytest.fixture
def biz():
    return BusinessStore(Database(":memory:"), today=lambda: TODAY)


def test_money_parsing_and_format():
    assert to_cents(12500) == 1_250_000 and to_cents(0.1 + 0.2) == 30
    assert to_cents("12.500,50") == to_cents("12,500.50") == to_cents("$ 12.500,50") == 1_250_050
    assert to_cents("1.250") == 125_000 and to_cents("99.99") == 9_999 and to_cents("1250,5") == 125_050
    assert to_cents("ARS 1.500") == to_cents("1.500 ARS") == 150_000
    for bad in (0, -5, "", "abc", True, "1e20", "12abc"):
        with pytest.raises(BusinessError):
            to_cents(bad)
    assert money(1_250_050) == "$ 12.500,50" and money(1_250_050, "USD") == "$ 12.500,50 USD"
    assert money(-500, "EUR") == "-5,00 EUR"
    assert period_range("week", TODAY) == ("2026-12-14", "2026-12-16")
    assert period_range("month", TODAY) == ("2026-12-01", "2026-12-16")


def test_transactions_and_summary(biz):
    ana = biz.save_client("Ana Gómez", phone="341 555-0101")
    rep = biz.add_repair("iPhone 12", "Pantalla rota", client="ana gómez", price="85.000")
    assert rep["client"] == "Ana Gómez" and rep["price_cents"] == 8_500_000 and rep["status"] == "received"
    biz.add_transaction("income", 85000, "Cambio de pantalla", category="Reparaciones", repair=rep["id"])
    biz.add_transaction("expense", "30.000", "Repuesto pantalla", category="repuestos")
    biz.add_transaction("income", 1000, "Venta vieja", occurred_on="2026-11-30")
    tx = biz.transactions(start="2026-12-01")
    assert len(tx) == 2 and tx[-1]["client"] == "Ana Gómez"  # el cliente sale de la reparación
    s = biz.summary(*period_range("month", TODAY))
    assert (s["income_cents"], s["expense_cents"], s["balance_cents"]) == (8_500_000, 3_000_000, 5_500_000)
    assert s["transactions"] == 2 and s["top_clients"] == [{"name": "Ana Gómez", "total_cents": 8_500_000}]
    assert {c["category"] for c in s["by_category"]} == {"reparaciones", "repuestos"}
    assert s["repairs_open"]["received"] == 1
    biz.update_repair(rep["id"], status="delivered")
    assert biz.summary("2026-12-01", date.today().isoformat())["repairs_delivered"] == 1
    empty = biz.summary("2025-01-01", "2025-01-31")
    assert empty["transactions"] == 0 and empty["income_cents"] == 0
    with pytest.raises(BusinessError):
        biz.add_transaction("gift", 10, "x y")
    with pytest.raises(BusinessError):
        biz.add_transaction("income", 10, "Cobro", client="Nadie")
    with pytest.raises(SecretRejected):
        biz.add_transaction("income", 10, "Tarjeta 4111 1111 1111 1111")
    assert biz.client(ana["id"])["phone"] == "341 555-0101"


def test_clients_and_stock(biz):
    c = biz.save_client("Juan", email="juan@example.com")
    again = biz.save_client("juan", phone="123")  # actualiza sin borrar el email
    assert again["id"] == c["id"] and again["email"] == "juan@example.com" and again["phone"] == "123"
    with pytest.raises(BusinessError):
        biz.save_client("Pedro", email="no-es-email")
    p = biz.save_product("Funda iPhone 12", sku="F12", min_stock=3, price=9500, stock=5)
    assert p["stock"] == 5 and not p["low"] and p["price_cents"] == 950_000
    p = biz.adjust_stock("F12", -3, "venta")
    assert p["stock"] == 2 and p["low"]
    with pytest.raises(BusinessError):
        biz.adjust_stock("Funda iPhone 12", -5)
    assert biz.product("F12")["stock"] == 2  # la operación fallida no dejó rastro
    assert [x["name"] for x in biz.products(low_only=True)] == ["Funda iPhone 12"]
    moves = biz.db.query("SELECT delta FROM stock_movements ORDER BY id")
    assert [m["delta"] for m in moves] == [5, -3]


def test_business_tools(make_client):
    client = make_client(ScriptedProvider([]))
    reg = client.app.state.coordinator.registry
    services = client.app.state.services
    services.settings.update({"autonomy_level": 3, "agents_enabled": {"business": True}})
    pol = Policy(services.settings.load())
    rec = reg.get("record_transaction")
    assert rec.agent == "business" and rec.risk == Risk.SENSITIVE
    args = {"kind": "income", "amount": 12500.5, "description": "Service notebook", "date": "2026-12-15"}
    assert pol.evaluate(rec, args).decision == Decision.CONFIRM  # incluso en nivel 3
    assert rec.describe_call(args) == ("Registrar INGRESO de $ 12.500,50 · «Service notebook» · fecha 2026-12-15")
    assert "inválidos" in rec.describe_call({**args, "kind": "regalo"})
    res = asyncio.run(rec.run(args))
    assert res.ok and "12.500,50" in res.summary
    out = json.loads(asyncio.run(reg.get("business_summary").run({"from": "2026-12-01", "to": "2026-12-31"})).content)
    assert out["income"] == "$ 12.500,50" and out["balance"] == "$ 12.500,50"
    out = json.loads(asyncio.run(reg.get("business_summary").run({"from": "2020-01-01", "to": "2020-01-31"})).content)
    assert out["note"] == "No hay movimientos registrados en el período."
    asyncio.run(reg.get("save_product").run({"name": "Cargador", "min_stock": 2, "initial_stock": 3}))
    low = json.loads(asyncio.run(reg.get("adjust_stock").run({"product": "cargador", "delta": -2})).content)
    assert low["alert"] == "Stock bajo: quedan 1 (mínimo 2)"
    assert pol.evaluate(reg.get("delete_transaction"), {"id": 1}).decision == Decision.CONFIRM
    assert "BORRAR el movimiento #1: INGRESO" in reg.get("delete_transaction").describe_call({"id": 1})
    assert pol.evaluate(reg.get("register_repair"), {"device": "PS5", "issue": "No enciende"}).decision \
        == Decision.ALLOW


def test_business_disabled_hides_tools_and_turn_confirms_amount(make_client):
    provider = ScriptedProvider([
        text_turn("¡Hola!"),
        tool_turn(("t1", "record_transaction", {"kind": "expense", "amount": 4300, "description": "Luz del local"})),
        text_turn("Registré el egreso."),
    ])
    client = make_client(provider)
    services = client.app.state.services
    services.settings.update({"agents_enabled": {"business": False}, "autonomy_level": 2})
    with client.websocket_connect(f"/ws?token={TOKEN}") as ws:
        ws.receive_json()
        ws.send_json({"type": "user_message", "text": "hola"})
        collect_until(ws, {"assistant_done", "error"})
    assert not any(t.startswith("record_") for t in provider.calls[0]["tools"])

    services.settings.update({"agents_enabled": {"business": True}})
    provider.calls.clear()
    with client.websocket_connect(f"/ws?token={TOKEN}") as ws:
        ws.receive_json()
        ws.send_json({"type": "user_message", "text": "Anotá que pagué la luz, 4300"})
        req = next(e for e in collect_until(ws, {"confirm_request"}) if e["type"] == "confirm_request")
        assert req["risk"] == "sensitive" and "EGRESO de $ 4.300,00" in req["description"]
        ws.send_json({"type": "confirm_response", "request_id": req["request_id"], "approved": False})
        collect_until(ws, {"assistant_done"})
    assert services.business.transactions() == []  # rechazado: no se guardó nada


def test_business_rest(make_client):
    client = make_client(ScriptedProvider([]))
    assert client.get("/api/business/summary").status_code == 409  # módulo desactivado por defecto
    client.put("/api/settings", json={"agents_enabled": {"business": True}})
    c = client.post("/api/business/clients", json={"name": "Ana", "phone": "341"}).json()
    r = client.post("/api/business/repairs", json={"device": "Moto G", "issue": "No carga", "client": c["id"],
                                                   "price": "15.000"}).json()
    assert r["price_cents"] == 1_500_000
    assert client.put(f"/api/business/repairs/{r['id']}", json={"status": "ready"}).json()["status"] == "ready"
    preview = client.post("/api/business/transactions/preview",
                          json={"kind": "income", "amount": "15.000", "description": "Moto G", "repair_id": r["id"]})
    assert preview.json()["text"].startswith("INGRESO de $ 15.000,00")
    assert client.get("/api/business/transactions").json()["transactions"] == []  # la vista previa no guarda
    t = client.post("/api/business/transactions",
                    json={"kind": "income", "amount": "15.000", "description": "Moto G", "repair_id": r["id"]}).json()
    assert t["client"] == "Ana"
    s = client.get("/api/business/summary?period=month").json()
    assert s["income_cents"] == 1_500_000 and s["repairs_open"]["ready"] == 1
    bad = client.post("/api/business/transactions", json={"kind": "income", "amount": "-3", "description": "x y"})
    assert bad.status_code == 422
    p = client.post("/api/business/products", json={"name": "Vidrio templado", "min_stock": 5, "stock": 6}).json()
    adj = client.post(f"/api/business/products/{p['id']}/stock", json={"delta": -2, "reason": "venta"}).json()
    assert adj["stock"] == 4 and adj["low"] is True
    assert client.delete(f"/api/business/transactions/{t['id']}").json() == {"deleted": True}
    audit = client.get("/api/audit?limit=20").json()["entries"]
    assert {"transaction_created", "transaction_deleted"} <= {e["event"] for e in audit}
