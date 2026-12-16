"""Agente Research — informes con fuentes.

La búsqueda y lectura de páginas las hacen las herramientas de servidor de Claude
(``web_search`` / ``web_fetch``), que el coordinador agrega cuando el agente está
activo. Aquí vive lo que necesita el equipo del usuario: guardar un informe en
Markdown con sus fuentes. Un informe sin fuentes no se guarda: JARVIS no presenta como
investigado algo que no buscó.
"""

from __future__ import annotations

import json
import re
import unicodedata
from datetime import datetime
from pathlib import Path
from typing import Any
from urllib.parse import urlparse

from ..platform import known_folders
from ..security.paths import PathDenied
from ..services import Services
from .base import Risk, Tool, ToolRegistry, ToolResult
from .files import path_guard

MAX_REPORT = 300_000


def slug(title: str) -> str:
    text = unicodedata.normalize("NFKD", title).encode("ascii", "ignore").decode()
    text = re.sub(r"[^A-Za-z0-9]+", "-", text).strip("-").lower()
    return text[:60].strip("-") or "informe"


def valid_source(src: dict[str, Any]) -> bool:
    try:
        u = urlparse(src.get("url", ""))
    except ValueError:
        return False
    return u.scheme in ("http", "https") and bool(u.netloc)


def render_report(title: str, body: str, sources: list[dict[str, str]], now: datetime) -> str:
    lines = [f"# {title.strip()}", "", f"_Informe de J.A.R.V.I.S. — {now:%d/%m/%Y %H:%M}_", "", body.strip(), "",
             "## Fuentes", ""]
    for i, s in enumerate(sources, 1):
        name = (s.get("title") or urlparse(s["url"]).netloc).replace("[", "(").replace("]", ")")
        lines.append(f"{i}. [{name}]({s['url']})")
    return "\n".join(lines) + "\n"


def free_name(folder: Path, base: str) -> Path:
    path = folder / f"{base}.md"
    n = 2
    while path.exists():
        path = folder / f"{base}-{n}.md"
        n += 1
    return path


def register(registry: ToolRegistry, services: Services, *, now=datetime.now) -> None:
    def default_folder() -> Path:
        return known_folders()["documents"] / "JARVIS" / "Informes"

    def target_folder(args: dict[str, Any]) -> Path:
        return path_guard(services).check(args.get("folder") or default_folder(), write=True)

    def assess(args: dict[str, Any]) -> tuple[Risk, str | None]:
        try:
            target_folder(args)
        except PathDenied as exc:
            return Risk.FORBIDDEN, str(exc)
        return Risk.ACTION, None

    def save_report(args: dict[str, Any]) -> ToolResult:
        sources = args["sources"]
        bad = [s.get("url") for s in sources if not valid_source(s)]
        if bad:
            return ToolResult.error(f"Fuentes inválidas (deben ser enlaces http/https): {', '.join(map(str, bad))}")
        try:
            folder = target_folder(args)
        except PathDenied as exc:
            return ToolResult.error(str(exc))
        stamp = now()
        try:
            folder.mkdir(parents=True, exist_ok=True)
            path = free_name(folder, f"{stamp:%Y-%m-%d}-{slug(args['title'])}")
            with path.open("x", encoding="utf-8", newline="\n") as fh:  # 'x': nunca sobrescribe
                fh.write(render_report(args["title"], args["content"], sources, stamp))
        except OSError as exc:
            return ToolResult.error(f"No pude guardar el informe: {exc}")
        payload = {"path": str(path), "sources": len(sources)}
        return ToolResult(True, json.dumps(payload, ensure_ascii=False), f"Informe guardado: {path.name}")

    source = {
        "type": "object",
        "properties": {"url": {"type": "string", "maxLength": 2000}, "title": {"type": "string", "maxLength": 300}},
        "required": ["url"],
        "additionalProperties": False,
    }
    registry.register(Tool(
        "save_report", "research",
        "Guarda un informe de investigación en Markdown (por defecto en Documentos\\JARVIS\\Informes) con la lista "
        "de fuentes al final. Úsalo sólo si el usuario pide guardar o exportar el informe, y sólo con fuentes que "
        "realmente consultaste en este turno o en la conversación.",
        {
            "type": "object",
            "properties": {
                "title": {"type": "string", "minLength": 3, "maxLength": 200},
                "content": {"type": "string", "minLength": 20, "maxLength": MAX_REPORT,
                            "description": "Cuerpo en Markdown, sin la sección de fuentes (se agrega sola)."},
                "sources": {"type": "array", "items": source, "minItems": 1, "maxItems": 50},
                "folder": {"type": "string", "description": "Carpeta destino opcional (dentro de las permitidas)."},
            },
            "required": ["title", "content", "sources"],
            "additionalProperties": False,
        },
        Risk.ACTION, save_report, assess=assess,
        describe=lambda a: f"Guardar el informe «{a.get('title')}» con {len(a.get('sources') or [])} fuentes en "
                           f"{a.get('folder') or 'Documentos/JARVIS/Informes'}",
    ))
