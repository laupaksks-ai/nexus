from __future__ import annotations

import asyncio
from datetime import datetime, timedelta

import pytest

from jarvis_core.automation import RoutineError, RoutineStore, ScheduleError, describe, next_run, validate
from jarvis_core.automation.scheduler import Scheduler
from jarvis_core.security.secrets_guard import SecretRejected
from jarvis_core.storage.db import Database
from jarvis_core.memory.store import MemoryStore
from jarvis_core.tools.base import Risk

from .conftest import TOKEN, ScriptedProvider, collect_until, text_turn

NOW = datetime(2026, 12, 16, 10, 0)  # miércoles


# ---------------------------------------------------------------- horarios


def test_validate_and_describe():
    assert validate({"type": "daily", "time": "08:30"}) == {"type": "daily", "time": "08:30", "days": list(range(7))}
    assert describe(validate({"type": "daily", "time": "08:30"})) == "Todos los días a las 08:30"
    assert describe(validate({"type": "daily", "time": "07:00", "days": [4, 0, 1, 2, 3]})) == \
        "De lunes a viernes a las 07:00"
    assert describe({"type": "daily", "time": "09:00", "days": [5]}) == "Los sábados a las 09:00"
    assert describe({"type": "daily", "time": "09:00", "days": [0, 2]}) == "Los lunes y miércoles a las 09:00"
    assert describe({"type": "interval", "minutes": 120}) == "Cada 2 horas"
    assert describe({"type": "interval", "minutes": 45}) == "Cada 45 minutos"
    assert describe({"type": "monthly", "day": 1, "time": "09:00"}) == "El día 1 de cada mes a las 09:00"
    assert describe(validate({"type": "once", "at": "2026-12-20T09:00"})) == "Una vez, el 20/12/2026 a las 09:00"
    for bad in ({"type": "daily", "time": "25:00"}, {"type": "interval", "minutes": 5}, {"type": "monthly", "day": 31,
                "time": "09:00"}, {"type": "weekly"}, {"type": "daily", "time": "08:00", "days": [7]}, "cada día"):
        with pytest.raises(ScheduleError):
            validate(bad)
    with pytest.raises(ScheduleError):
        validate({"type": "once", "at": "2026-12-16T09:00"}, now=NOW)


def test_next_run():
    daily = validate({"type": "daily", "time": "08:30"})
    assert next_run(daily, NOW) == datetime(2026, 12, 17, 8, 30)
    assert next_run(daily, datetime(2026, 12, 16, 8, 29, 59)) == datetime(2026, 12, 16, 8, 30)
    assert next_run(daily, datetime(2026, 12, 16, 8, 30, 30)) == datetime(2026, 12, 17, 8, 30)
    weekdays = validate({"type": "daily", "time": "08:00", "days": [0, 1, 2, 3, 4]})
    assert next_run(weekdays, datetime(2026, 12, 18, 9, 0)) == datetime(2026, 12, 21, 8, 0)  # viernes → lunes
    monthly = validate({"type": "monthly", "day": 1, "time": "09:00"})
    assert next_run(monthly, NOW) == datetime(2027, 1, 1, 9, 0)
    assert next_run({"type": "interval", "minutes": 30}, NOW) == NOW + timedelta(minutes=30)
    once = validate({"type": "once", "at": "2026-12-20T09:00"})
    assert next_run(once, NOW) == datetime(2026, 12, 20, 9, 0)
    assert next_run(once, datetime(2026, 12, 20, 9, 0)) is None


# ---------------------------------------------------------------- almacenamiento


@pytest.fixture
def store():
    clock = {"now": NOW}
    s = RoutineStore(Database(":memory:"), now=lambda: clock["now"])
    s.clock = clock  # type: ignore[attr-defined]
    return s


def test_store_crud_and_validation(store):
    r = store.add("Resumen matutino", "Dime las tareas de hoy", {"type": "daily", "time": "08:00"})
    assert r["next_run_at"] == "2026-12-17T08:00" and r["schedule_text"] == "Todos los días a las 08:00"
    assert store.find("resumen MATUTINO")["id"] == r["id"] and store.find(str(r["id"]))["id"] == r["id"]
    with pytest.raises(RoutineError):
        store.add("resumen matutino", "otra cosa más", {"type": "daily", "time": "09:00"})
    with pytest.raises(SecretRejected):
        store.add("Banco", "Entra con la contraseña es Toby2024!", {"type": "daily", "time": "09:00"})
    paused = store.update(r["id"], enabled=False)
    assert not paused["enabled"] and paused["next_run_at"] is None
    resumed = store.update(r["id"], enabled=True, schedule={"type": "interval", "minutes": 60})
    assert resumed["next_run_at"] == "2026-12-16T11:00" and resumed["schedule_text"] == "Cada hora"
    assert store.delete(r["id"]) and store.get(r["id"]) is None


def test_once_routine_disables_after_running(store):
    r = store.add("Llamar", "Recuérdame llamar al proveedor", {"type": "once", "at": "2026-12-16T12:00"})
    store.clock["now"] = datetime(2026, 12, 16, 12, 0, 20)
    assert [d["id"] for d in store.due(store.clock["now"])] == [r["id"]]
    store.advance(r["id"], store.clock["now"], ran=True)
    after = store.get(r["id"])
    assert not after["enabled"] and after["next_run_at"] is None and after["last_run_at"] == "2026-12-16T12:00"
    with pytest.raises(RoutineError):
        store.update(r["id"], enabled=True)  # ya pasó: hay que darle fecha nueva


# ---------------------------------------------------------------- planificador


class FakeCoordinator:
    busy = False


def test_missed_routines_are_skipped_not_run(store):
    r = store.add("Backup", "Revisa la carpeta de respaldos", {"type": "daily", "time": "08:00"})
    events: list[dict] = []

    async def broadcast(ev):
        events.append(ev)

    sched = Scheduler(store, FakeCoordinator(), broadcast, now=lambda: datetime(2026, 12, 17, 18, 0))
    asyncio.run(sched.tick())
    runs = store.runs(r["id"])
    assert [x["status"] for x in runs] == ["skipped"] and "no estaba" in runs[0]["summary"]
    assert store.get(r["id"])["next_run_at"] == "2026-12-18T08:00"
    assert events[0]["type"] == "routine_run" and events[0]["run"]["status"] == "skipped"


def test_busy_coordinator_postpones(store):
    r = store.add("Backup", "Revisa la carpeta de respaldos", {"type": "daily", "time": "08:00"})
    busy = FakeCoordinator()
    busy.busy = True

    async def broadcast(ev):
        raise AssertionError("no debería avisar")

    sched = Scheduler(store, busy, broadcast, now=lambda: datetime(2026, 12, 17, 8, 1))
    asyncio.run(sched.tick())
    assert store.runs(r["id"]) == [] and store.get(r["id"])["next_run_at"] == "2026-12-17T08:00"


def test_task_reminders_once(store):
    mem = MemoryStore(store.db, None)
    t = mem.add_task("Pagar la luz", due="2026-12-16T09:30")
    mem.add_task("Sin hora", due="2026-12-16")
    mem.add_task("Vieja", due="2026-12-10T09:00")
    mem.add_task("Futura", due="2026-12-16T11:00")
    events: list[dict] = []

    async def broadcast(ev):
        events.append(ev)

    sched = Scheduler(store, FakeCoordinator(), broadcast, now=lambda: NOW)
    asyncio.run(sched.tick())
    asyncio.run(sched.tick())
    assert [(e["kind"], e["body"]) for e in events] == [("task", "Pagar la luz")]
    mem.update_task(t["id"], due="2026-12-16T09:45")  # nueva hora: vuelve a avisar
    asyncio.run(sched.tick())
    assert len(events) == 2


def test_routine_runs_as_background_turn(make_client):
    provider = ScriptedProvider([text_turn("Tienes 2 tareas para hoy."), text_turn("Hola")])
    client = make_client(provider)
    with client:
        r = client.post("/api/routines", json={"name": "Resumen", "prompt": "Dime mis tareas de hoy",
                                               "schedule": {"type": "daily", "time": "08:00"}}).json()
        assert r["schedule_text"] == "Todos los días a las 08:00"
        with client.websocket_connect(f"/ws?token={TOKEN}") as ws:
            ws.receive_json()
            assert client.post(f"/api/routines/{r['id']}/run").json()["running"]["name"] == "Resumen"
            events = collect_until(ws, {"routine_run"})
        turn = [e for e in events if e["type"] != "routine_run"]
        assert turn and all(e.get("background") is True and e.get("routine") == "Resumen" for e in turn)
        done = events[-1]
        assert done["run"]["status"] == "done" and done["run"]["summary"] == "Tienes 2 tareas para hoy."
        assert done["notify"] is True and done["run"]["trigger"] == "manual"
        conv = client.get(f"/api/conversations/{done['run']['conversation_id']}").json()
        assert conv["title"] == "Rutina · Resumen"
        assert conv["messages"][0]["display_text"] == "Dime mis tareas de hoy"  # la nota no se muestra
        sent = provider.calls[0]["messages"][-1]["content"]
        assert any("Rutina programada «Resumen»" in b.get("text", "") for b in sent)
        assert client.get("/api/routines").json()["routines"][0]["last_run"]["status"] == "done"
        assert client.get("/api/routines/runs").json()["runs"][0]["routine"] == "Resumen"


def test_routine_rest_validation_and_busy(make_client):
    client = make_client(ScriptedProvider([]))
    bad = client.post("/api/routines", json={"name": "X1", "prompt": "hacer algo", "schedule": {"type": "nope"}})
    assert bad.status_code == 422
    r = client.post("/api/routines", json={"name": "Pausa", "prompt": "hacer algo útil",
                                           "schedule": {"type": "interval", "minutes": 30}}).json()
    upd = client.put(f"/api/routines/{r['id']}", json={"enabled": False}).json()
    assert upd["enabled"] is False and upd["next_run_at"] is None
    assert client.put("/api/routines/999", json={"enabled": False}).status_code == 404
    assert client.delete(f"/api/routines/{r['id']}").json() == {"deleted": True}


def test_routine_tools_risks(make_client):
    client = make_client(ScriptedProvider([]))
    reg = client.app.state.coordinator.registry
    create = reg.get("create_routine")
    assert create.agent == "productivity" and create.risk == Risk.SENSITIVE
    desc = create.describe_call({"name": "Resumen", "prompt": "Dime mis tareas",
                                 "schedule": {"type": "daily", "time": "08:00", "days": [0, 1, 2, 3, 4]}})
    assert desc == "Programar la rutina «Resumen» — De lunes a viernes a las 08:00: «Dime mis tareas»"
    update = reg.get("update_routine")
    assert update.effective_risk({"routine": "Resumen", "enabled": False})[0] == Risk.ACTION
    assert update.effective_risk({"routine": "Resumen", "enabled": True})[0] == Risk.SENSITIVE
    assert update.effective_risk({"routine": "Resumen", "prompt": "otra cosa"})[0] == Risk.SENSITIVE
    res = asyncio.run(reg.get("create_routine").run(
        {"name": "Resumen", "prompt": "Dime mis tareas", "schedule": {"type": "interval", "minutes": 60}}))
    assert res.ok and "Cada hora" in res.summary
    res = asyncio.run(reg.get("update_routine").run({"routine": "resumen", "enabled": False}))
    assert res.ok and "en pausa" in res.summary
    assert not asyncio.run(reg.get("delete_routine").run({"routine": "no existe"})).ok
