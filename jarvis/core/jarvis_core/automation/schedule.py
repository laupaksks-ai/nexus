"""Horarios de las rutinas (hora local del equipo).

Formatos (JSON):

* ``{"type": "once", "at": "2026-12-20T09:00"}`` — una sola vez.
* ``{"type": "daily", "time": "08:30", "days": [0, 1, 2, 3, 4]}`` — a una hora, los
  días indicados (0 = lunes … 6 = domingo; sin ``days``, todos los días).
* ``{"type": "monthly", "day": 1, "time": "09:00"}`` — un día del mes (1–28).
* ``{"type": "interval", "minutes": 60}`` — cada N minutos (mínimo 15).
"""

from __future__ import annotations

import re
from datetime import date, datetime, timedelta
from typing import Any

MIN_INTERVAL = 15
MAX_INTERVAL = 7 * 24 * 60
DAY_NAMES = ("lunes", "martes", "miércoles", "jueves", "viernes", "sábado", "domingo")
_TIME = re.compile(r"^([01]\d|2[0-3]):[0-5]\d$")


class ScheduleError(ValueError):
    pass


def _time(value: Any) -> str:
    if not isinstance(value, str) or not _TIME.match(value):
        raise ScheduleError("La hora debe tener formato HH:MM (24 h)")
    return value


def validate(spec: Any, *, now: datetime | None = None) -> dict[str, Any]:
    """Normaliza y valida un horario. ``now`` exige que 'once' sea futura."""
    if not isinstance(spec, dict):
        raise ScheduleError("El horario debe ser un objeto")
    kind = spec.get("type")
    if kind == "once":
        at = spec.get("at")
        try:
            when = datetime.fromisoformat(str(at)).replace(second=0, microsecond=0, tzinfo=None)
        except ValueError as exc:
            raise ScheduleError("'at' debe tener formato AAAA-MM-DDTHH:MM") from exc
        if now is not None and when <= now:
            raise ScheduleError("La fecha de una rutina única debe ser futura")
        return {"type": "once", "at": when.isoformat(timespec="minutes")}
    if kind == "daily":
        days = spec.get("days")
        if days is None or days == []:
            days = list(range(7))
        if not isinstance(days, list) or not all(isinstance(d, int) and 0 <= d <= 6 for d in days):
            raise ScheduleError("'days' debe ser una lista de 0 (lunes) a 6 (domingo)")
        return {"type": "daily", "time": _time(spec.get("time")), "days": sorted(set(days))}
    if kind == "monthly":
        day = spec.get("day")
        if not isinstance(day, int) or not 1 <= day <= 28:
            raise ScheduleError("'day' debe ser un día entre 1 y 28")
        return {"type": "monthly", "day": day, "time": _time(spec.get("time"))}
    if kind == "interval":
        minutes = spec.get("minutes")
        if not isinstance(minutes, int) or not MIN_INTERVAL <= minutes <= MAX_INTERVAL:
            raise ScheduleError(f"'minutes' debe estar entre {MIN_INTERVAL} y {MAX_INTERVAL}")
        return {"type": "interval", "minutes": minutes}
    raise ScheduleError("Tipo de horario desconocido (once, daily, monthly, interval)")


def _at(day: date, hhmm: str) -> datetime:
    h, m = map(int, hhmm.split(":"))
    return datetime(day.year, day.month, day.day, h, m)


def next_run(spec: dict[str, Any], after: datetime) -> datetime | None:
    """Próxima ejecución estrictamente posterior a ``after`` (``None`` si ya no hay)."""
    after = after.replace(second=0, microsecond=0)
    kind = spec["type"]
    if kind == "once":
        when = datetime.fromisoformat(spec["at"])
        return when if when > after else None
    if kind == "interval":
        return after + timedelta(minutes=spec["minutes"])
    if kind == "daily":
        for offset in range(8):
            day = after.date() + timedelta(days=offset)
            cand = _at(day, spec["time"])
            if cand > after and day.weekday() in spec["days"]:
                return cand
        return None
    if kind == "monthly":
        year, month = after.year, after.month
        for _ in range(13):
            cand = _at(date(year, month, spec["day"]), spec["time"])
            if cand > after:
                return cand
            year, month = (year + 1, 1) if month == 12 else (year, month + 1)
    return None


def describe(spec: dict[str, Any]) -> str:
    kind = spec["type"]
    if kind == "once":
        when = datetime.fromisoformat(spec["at"])
        return f"Una vez, el {when:%d/%m/%Y} a las {when:%H:%M}"
    if kind == "interval":
        m = spec["minutes"]
        if m % 1440 == 0:
            return "Cada día" if m == 1440 else f"Cada {m // 1440} días"
        if m % 60 == 0:
            return "Cada hora" if m == 60 else f"Cada {m // 60} horas"
        return f"Cada {m} minutos"
    if kind == "monthly":
        return f"El día {spec['day']} de cada mes a las {spec['time']}"
    days = spec["days"]
    if len(days) == 7:
        when = "Todos los días"
    elif days == [0, 1, 2, 3, 4]:
        when = "De lunes a viernes"
    elif days == [5, 6]:
        when = "Sábados y domingos"
    elif len(days) == 1:
        when = f"Los {DAY_NAMES[days[0]]}" + ("" if DAY_NAMES[days[0]].endswith("s") else "s")
    else:
        names = [DAY_NAMES[d] for d in days]
        when = "Los " + ", ".join(names[:-1]) + " y " + names[-1]
    return f"{when} a las {spec['time']}"
