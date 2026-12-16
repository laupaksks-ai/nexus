"""Planificador: ejecuta rutinas a su hora y avisa los recordatorios de tareas.

* Revisa cada ``poll_s`` segundos (30 por defecto). Si JARVIS está ocupado con otra
  tarea, la rutina espera a que termine.
* Si la hora pasó hace más de ``MISSED_GRACE`` (el equipo estaba apagado o JARVIS
  cerrado), la ejecución se registra como **salteada** y se programa la siguiente: no
  se dispara una tanda de rutinas atrasadas al encender.
* Una rutina corre como un turno normal del coordinador con el dueño ``SCHEDULER``:
  respeta el nivel de autonomía y las autorizaciones, cualquier interfaz conectada
  puede autorizar o detenerla, y sus eventos llevan ``background: true``.
* Las tareas con hora (``AAAA-MM-DDTHH:MM``) generan un aviso de Windows una sola vez.
"""

from __future__ import annotations

import asyncio
import logging
from collections.abc import Awaitable, Callable
from datetime import datetime, timedelta
from typing import Any

from ..brain.coordinator import SCHEDULER, Coordinator
from .store import RoutineStore

log = logging.getLogger(__name__)

Broadcast = Callable[[dict[str, Any]], Awaitable[None]]
MISSED_GRACE = timedelta(hours=2)
REMINDER_MAX_AGE = timedelta(hours=24)

ROUTINE_NOTE = (
    "[Rutina programada «{name}», ejecutada automáticamente ({trigger}). El usuario puede no estar "
    "mirando: haz lo pedido y termina con un resumen breve del resultado. Si una acción necesita "
    "autorización y nadie responde, se cancela; no busques otra vía.]"
)


class Scheduler:
    def __init__(self, store: RoutineStore, coordinator: Coordinator, broadcast: Broadcast, *,
                 now: Callable[[], datetime] = datetime.now, poll_s: float = 30) -> None:
        self.store = store
        self.coordinator = coordinator
        self.broadcast = broadcast
        self.now = now
        self.poll_s = poll_s
        self.current: dict[str, Any] | None = None  # rutina en ejecución
        self._runs: set[asyncio.Task] = set()

    async def loop(self) -> None:
        if n := self.store.interrupted_runs():
            log.warning("%d ejecuciones de rutinas quedaron interrumpidas", n)
        try:
            while True:
                try:
                    await self.tick()
                except Exception:  # noqa: BLE001 — un fallo puntual no detiene el planificador
                    log.exception("Fallo en el planificador")
                await asyncio.sleep(self.poll_s)
        except asyncio.CancelledError:
            for task in self._runs:
                task.cancel()

    async def tick(self) -> None:
        now = self.now()
        await self._reminders(now)
        for routine in self.store.due(now):
            scheduled = datetime.fromisoformat(routine["next_run_at"])
            if now - scheduled > MISSED_GRACE:
                run_id = self.store.record_skip(
                    routine["id"], f"No se ejecutó a las {scheduled:%H:%M} del {scheduled:%d/%m}: JARVIS no estaba "
                                   "en funcionamiento.")
                self.store.advance(routine["id"], now, ran=False)
                await self._announce(routine, run_id)
                continue
            if self.coordinator.busy:
                return  # se reintenta en la próxima revisión
            self.store.advance(routine["id"], now, ran=True)
            self.start(routine, "schedule")
            return  # de a una: el coordinador ejecuta un turno a la vez

    def start(self, routine: dict[str, Any], trigger: str) -> asyncio.Task:
        """Inicia la rutina ya mismo (lanza ``RuntimeError('busy')`` si hay otro turno)."""
        name = routine["name"]

        async def emit(event: dict[str, Any]) -> None:
            await self.broadcast({**event, "background": True, "routine": name})

        task_turn = self.coordinator.start_turn(
            owner=SCHEDULER, conversation_id=None, text=routine["prompt"], emit=emit, title=f"Rutina · {name}",
            note=ROUTINE_NOTE.format(name=name, trigger="programada" if trigger == "schedule" else "a pedido"),
        )
        run_id = self.store.start_run(routine["id"], trigger)
        self.current = {"routine_id": routine["id"], "name": name, "run_id": run_id}
        task = asyncio.create_task(self._finish(routine, run_id, task_turn))
        self._runs.add(task)
        task.add_done_callback(self._runs.discard)
        return task

    async def _finish(self, routine: dict[str, Any], run_id: int, turn: asyncio.Task) -> None:
        try:
            outcome = await turn
            status = outcome.status if outcome.status in ("done", "error", "cancelled", "refused") else "error"
            summary = outcome.text if status == "done" else (outcome.error or outcome.text)
            self.store.finish_run(run_id, status, summary=summary or "Sin respuesta de texto.",
                                  conversation_id=outcome.conversation_id)
        except asyncio.CancelledError:
            self.store.finish_run(run_id, "cancelled", summary="Detenida.")
            raise
        except Exception as exc:  # noqa: BLE001
            log.exception("Rutina %s falló", routine["name"])
            self.store.finish_run(run_id, "error", summary=str(exc))
        finally:
            self.current = None
        await self._announce(routine, run_id)

    async def _announce(self, routine: dict[str, Any], run_id: int) -> None:
        run = self.store.run(run_id) or {}
        await self.broadcast({"type": "routine_run", "run": run, "notify": bool(routine.get("notify"))})

    async def _reminders(self, now: datetime) -> None:
        for task in self.store.due_reminders(now):
            self.store.mark_reminded(task["id"])
            if now - datetime.fromisoformat(task["due"]) > REMINDER_MAX_AGE:
                continue  # muy vieja: ya figura como vencida en Proyectos, no se avisa tarde
            await self.broadcast({"type": "notification", "kind": "task", "title": "Recordatorio",
                                  "body": task["title"], "task_id": task["id"]})
