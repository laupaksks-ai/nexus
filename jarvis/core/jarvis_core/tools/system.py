"""Agente System: información real del equipo (sólo lectura).

Todas las cifras salen de ``psutil`` y del reloj del sistema; si un dato no está
disponible (p. ej. batería en un equipo de escritorio) se informa como ``null``.
"""

from __future__ import annotations

import json
import platform
import time
from datetime import datetime
from typing import Any

import psutil

from .base import Risk, Tool, ToolRegistry, ToolResult

GB = 1024**3


def _round(value: float, digits: int = 1) -> float:
    return round(float(value), digits)


def system_snapshot(top: int = 5) -> dict[str, Any]:
    """Instantánea del sistema. También la usa la sección Sistema de la interfaz."""
    vm = psutil.virtual_memory()
    disks = []
    for part in psutil.disk_partitions(all=False):
        if "cdrom" in part.opts or not part.fstype:
            continue
        try:
            usage = psutil.disk_usage(part.mountpoint)
        except (PermissionError, OSError):
            continue
        if usage.total < 1 * GB:  # montajes virtuales o del sistema, no discos de usuario
            continue
        disks.append(
            {
                "mount": part.mountpoint,
                "fstype": part.fstype,
                "total_gb": _round(usage.total / GB),
                "used_gb": _round(usage.used / GB),
                "percent": _round(usage.percent),
            }
        )

    battery = None
    sensors = getattr(psutil, "sensors_battery", None)
    if sensors is not None:
        try:
            b = sensors()
        except Exception:
            b = None
        if b is not None:
            battery = {
                "percent": _round(b.percent),
                "plugged": b.power_plugged,
                "minutes_left": None if b.secsleft in (psutil.POWER_TIME_UNLIMITED, psutil.POWER_TIME_UNKNOWN)
                else int(b.secsleft // 60),
            }

    boot = psutil.boot_time()
    return {
        "os": f"{platform.system()} {platform.release()}",
        "os_version": platform.version(),
        "machine": platform.machine(),
        "hostname": platform.node(),
        "cpu": {
            "percent": _round(psutil.cpu_percent(interval=0.3)),
            "cores_logical": psutil.cpu_count(logical=True),
            "cores_physical": psutil.cpu_count(logical=False),
        },
        "memory": {
            "total_gb": _round(vm.total / GB),
            "used_gb": _round((vm.total - vm.available) / GB),
            "percent": _round(vm.percent),
        },
        "disks": disks,
        "battery": battery,
        "uptime_hours": _round((time.time() - boot) / 3600),
        "top_processes": top_processes(top, "memory"),
    }


def top_processes(limit: int, sort_by: str) -> list[dict[str, Any]]:
    procs = []
    for p in psutil.process_iter(["pid", "name", "memory_info", "cpu_percent"]):
        info = p.info
        mem = info.get("memory_info")
        procs.append(
            {
                "pid": info["pid"],
                "name": info.get("name") or "?",
                "memory_mb": _round(mem.rss / 1024**2) if mem else 0.0,
                "cpu_percent": _round(info.get("cpu_percent") or 0.0),
            }
        )
    key = "cpu_percent" if sort_by == "cpu" else "memory_mb"
    procs.sort(key=lambda p: p[key], reverse=True)
    return procs[:limit]


def _get_system_status(_: dict[str, Any]) -> ToolResult:
    snap = system_snapshot(top=5)
    summary = f"CPU {snap['cpu']['percent']}% · RAM {snap['memory']['percent']}%"
    return ToolResult(True, json.dumps(snap, ensure_ascii=False), summary)


def _get_datetime(_: dict[str, Any]) -> ToolResult:
    now = datetime.now().astimezone()
    data = {
        "iso": now.isoformat(timespec="seconds"),
        "weekday": now.strftime("%A"),
        "timezone": now.tzname(),
        "utc_offset": now.strftime("%z"),
    }
    return ToolResult(True, json.dumps(data), now.strftime("%Y-%m-%d %H:%M"))


def _list_processes(args: dict[str, Any]) -> ToolResult:
    sort_by = args.get("sort_by", "memory")
    limit = args.get("limit", 10)
    if sort_by == "cpu":
        # cpu_percent necesita dos muestras: la primera inicializa los contadores.
        for p in psutil.process_iter():
            try:
                p.cpu_percent(None)
            except psutil.Error:
                pass
        time.sleep(0.5)
    procs = top_processes(limit, sort_by)
    return ToolResult(True, json.dumps(procs, ensure_ascii=False), f"{len(procs)} procesos por {sort_by}")


def register(registry: ToolRegistry) -> None:
    registry.register(
        Tool(
            name="get_system_status",
            agent="system",
            description=(
                "Obtiene el estado actual del equipo: sistema operativo, uso de CPU y memoria, "
                "discos, batería, tiempo encendido y procesos que más memoria usan."
            ),
            input_schema={"type": "object", "properties": {}, "additionalProperties": False},
            risk=Risk.READ,
            handler=_get_system_status,
        )
    )
    registry.register(
        Tool(
            name="get_datetime",
            agent="system",
            description="Devuelve la fecha, hora, día de la semana y zona horaria locales del equipo.",
            input_schema={"type": "object", "properties": {}, "additionalProperties": False},
            risk=Risk.READ,
            handler=_get_datetime,
        )
    )
    registry.register(
        Tool(
            name="list_processes",
            agent="system",
            description="Lista los procesos que más CPU o memoria consumen en este momento.",
            input_schema={
                "type": "object",
                "properties": {
                    "sort_by": {"type": "string", "enum": ["memory", "cpu"]},
                    "limit": {"type": "integer", "minimum": 1, "maximum": 50},
                },
                "additionalProperties": False,
            },
            risk=Risk.READ,
            handler=_list_processes,
        )
    )
