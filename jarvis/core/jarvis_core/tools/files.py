"""Agente Computer — archivos y carpetas.

Todas las rutas pasan por :class:`~jarvis_core.security.paths.PathGuard` dos veces:
al evaluar el riesgo (rutas prohibidas o fuera de las carpetas permitidas se bloquean
antes de preguntar) y al ejecutar. Borrar envía a la **Papelera de reciclaje**
(recuperable) y siempre pide autorización; nunca se sobrescribe un archivo sin ella.
"""

from __future__ import annotations

import fnmatch
import json
import os
import shutil
import time
from datetime import datetime, timedelta
from pathlib import Path
from typing import Any

from ..platform import normalize, open_default
from ..security.paths import PathDenied, PathGuard
from ..services import Services
from .base import Risk, Tool, ToolRegistry, ToolResult

EXECUTABLE = {".exe", ".bat", ".cmd", ".ps1", ".vbs", ".vbe", ".js", ".jse", ".msi", ".com", ".scr", ".lnk",
              ".reg", ".jar", ".hta", ".wsf", ".pif", ".cpl", ".appref-ms"}
MAX_READ = 200_000
MAX_WRITE = 500_000
SEARCH_MAX_SCANNED = 60_000
SEARCH_MAX_SECONDS = 8.0

ORGANIZE_GROUPS: dict[str, set[str]] = {
    "Imágenes": {".jpg", ".jpeg", ".png", ".gif", ".bmp", ".webp", ".heic", ".svg", ".tif", ".tiff", ".ico", ".raw"},
    "Documentos": {".pdf", ".doc", ".docx", ".odt", ".rtf", ".txt", ".md", ".xls", ".xlsx", ".ods", ".csv",
                   ".ppt", ".pptx", ".odp", ".epub"},
    "Videos": {".mp4", ".mkv", ".avi", ".mov", ".wmv", ".webm", ".flv", ".m4v"},
    "Música": {".mp3", ".wav", ".flac", ".aac", ".ogg", ".m4a", ".wma", ".opus"},
    "Comprimidos": {".zip", ".rar", ".7z", ".tar", ".gz", ".bz2", ".xz", ".iso"},
    "Instaladores": {".exe", ".msi", ".msix", ".appx", ".appinstaller"},
    "Código": {".py", ".js", ".ts", ".tsx", ".jsx", ".html", ".css", ".json", ".xml", ".yml", ".yaml", ".java",
               ".c", ".cpp", ".cs", ".go", ".rs", ".php", ".rb", ".sql", ".sh", ".ipynb"},
}


def _json(data: Any) -> str:
    return json.dumps(data, ensure_ascii=False, default=str)


def _entry(p: Path) -> dict[str, Any]:
    try:
        st = p.stat()
    except OSError:
        return {"name": p.name, "path": str(p), "type": "unknown"}
    is_dir = p.is_dir()
    return {
        "name": p.name,
        "path": str(p),
        "type": "folder" if is_dir else "file",
        "size_bytes": None if is_dir else st.st_size,
        "modified": datetime.fromtimestamp(st.st_mtime).isoformat(timespec="seconds"),
    }


def _human(n: int) -> str:
    size = float(n)
    for unit in ("B", "KB", "MB", "GB"):
        if size < 1024:
            return f"{size:.0f} {unit}" if unit == "B" else f"{size:.1f} {unit}"
        size /= 1024
    return f"{size:.1f} TB"


def organize_plan(folder: Path) -> list[dict[str, str]]:
    """Plan para ordenar los archivos sueltos de una carpeta en subcarpetas por tipo."""
    plan = []
    for p in sorted(folder.iterdir(), key=lambda x: x.name.lower()):
        if not p.is_file() or p.name.startswith(".") or p.suffix.lower() in {".lnk", ".ini", ".url"}:
            continue
        ext = p.suffix.lower()
        group = next((g for g, exts in ORGANIZE_GROUPS.items() if ext in exts), "Otros")
        target = folder / group / p.name
        n = 2
        while target.exists():
            target = folder / group / f"{p.stem} ({n}){p.suffix}"
            n += 1
        plan.append({"from": str(p), "to": str(target), "group": group})
    return plan


def path_guard(services: Services) -> PathGuard:
    """Guardián de rutas con la configuración vigente (carpetas permitidas y datos propios)."""
    settings = services.settings.load()
    cfg = services.config
    protected = [cfg.config_dir, cfg.data_dir] if cfg is not None else []
    return PathGuard(settings.allowed_roots, protected)


def register(registry: ToolRegistry, services: Services) -> None:
    def guard() -> PathGuard:
        return path_guard(services)

    def assess_paths(*fields: str, write: tuple[str, ...] = ()):
        def assess(args: dict[str, Any]) -> tuple[Risk, str | None]:
            g = guard()
            for f in fields:
                if args.get(f):
                    try:
                        g.check(args[f], write=f in write)
                    except PathDenied as exc:
                        return Risk.FORBIDDEN, str(exc)
            return Risk.READ, None
        return assess

    def denied(fn):
        def wrapper(args: dict[str, Any]) -> ToolResult:
            try:
                return fn(args)
            except PathDenied as exc:
                return ToolResult.error(str(exc))
            except FileNotFoundError as exc:
                return ToolResult.error(f"No existe: {exc.filename or exc}")
            except PermissionError as exc:
                return ToolResult.error(f"Windows denegó el acceso: {exc.filename or exc}")
            except OSError as exc:
                return ToolResult.error(f"Error del sistema de archivos: {exc}")
        return wrapper

    # ------------------------------------------------------------------ lectura

    @denied
    def list_directory(args: dict[str, Any]) -> ToolResult:
        folder = guard().check(args.get("path") or "~")
        if not folder.is_dir():
            return ToolResult.error(f"{folder} no es una carpeta")
        pattern = args.get("pattern")
        items = []
        for p in folder.iterdir():
            if not args.get("include_hidden") and p.name.startswith("."):
                continue
            if pattern and not fnmatch.fnmatch(p.name.lower(), pattern.lower()):
                continue
            items.append(_entry(p))
        items.sort(key=lambda e: (e["type"] != "folder", e["name"].lower()))
        limit = args.get("limit", 200)
        payload = {"path": str(folder), "total": len(items), "items": items[:limit]}
        if len(items) > limit:
            payload["truncated"] = True
        return ToolResult(True, _json(payload), f"{len(items)} elementos en {folder.name or folder}")

    @denied
    def search_files(args: dict[str, Any]) -> ToolResult:
        g = guard()
        roots = [g.check(args["root"])] if args.get("root") else g.roots
        query = args.get("query", "").strip()
        glob = any(c in query for c in "*?[")
        words = normalize(query).split() if not glob else []
        exts = {("." + e.lower().lstrip(".")) for e in args.get("extensions", [])}
        since = None
        if args.get("modified_within_days"):
            since = (datetime.now() - timedelta(days=args["modified_within_days"])).timestamp()
        kind = args.get("kind", "any")
        limit = args.get("limit", 50)
        found: list[dict[str, Any]] = []
        scanned, started, complete = 0, time.monotonic(), True
        for root in roots:
            for dirpath, dirnames, filenames in os.walk(root):
                dirnames[:] = [d for d in dirnames if not g.is_hidden_noise(d)]
                candidates = ([(d, True) for d in dirnames] if kind != "file" else []) + (
                    [(f, False) for f in filenames] if kind != "folder" else [])
                for name, is_dir in candidates:
                    scanned += 1
                    if glob:
                        ok = fnmatch.fnmatch(name.lower(), query.lower())
                    else:
                        n = normalize(name)
                        ok = all(w in n for w in words)
                    if ok and exts and (is_dir or Path(name).suffix.lower() not in exts):
                        ok = False
                    if ok:
                        p = Path(dirpath) / name
                        if since is not None:
                            try:
                                if p.stat().st_mtime < since:
                                    continue
                            except OSError:
                                continue
                        try:
                            g.check(p)
                        except PathDenied:
                            continue
                        found.append(_entry(p))
                        if len(found) >= limit:
                            break
                if len(found) >= limit:
                    break
                if scanned > SEARCH_MAX_SCANNED or time.monotonic() - started > SEARCH_MAX_SECONDS:
                    complete = False
                    break
            if len(found) >= limit or not complete:
                break
        found.sort(key=lambda e: e.get("modified") or "", reverse=True)
        payload = {"results": found, "scanned": scanned, "complete": complete,
                   "searched_in": [str(r) for r in roots]}
        if not complete:
            payload["note"] = "Búsqueda parcial (límite de tiempo); se puede acotar con 'root' o 'extensions'."
        if not found:
            payload["note"] = (payload.get("note", "") + " No se encontró nada: no inventes resultados.").strip()
        return ToolResult(True, _json(payload), f"{len(found)} resultados" + ("" if complete else " (parcial)"))

    @denied
    def read_text_file(args: dict[str, Any]) -> ToolResult:
        path = guard().check(args["path"])
        if not path.is_file():
            return ToolResult.error(f"{path} no es un archivo")
        size = path.stat().st_size
        with path.open("rb") as fh:
            raw = fh.read(MAX_READ + 1)
        if b"\x00" in raw[:8192]:
            return ToolResult.error("Es un archivo binario; sólo se leen archivos de texto.")
        for enc in ("utf-8-sig", "cp1252", "latin-1"):
            try:
                text = raw[:MAX_READ].decode(enc)
                break
            except UnicodeDecodeError:
                continue
        max_chars = args.get("max_chars", 20_000)
        truncated = len(text) > max_chars or size > MAX_READ
        payload = {"path": str(path), "size_bytes": size, "truncated": truncated, "content": text[:max_chars]}
        return ToolResult(True, _json(payload), f"{path.name} ({_human(size)})")

    # ------------------------------------------------------------------ escritura

    @denied
    def create_folder(args: dict[str, Any]) -> ToolResult:
        path = guard().check(args["path"], write=True)
        existed = path.is_dir()
        path.mkdir(parents=True, exist_ok=True)
        return ToolResult(True, _json({"path": str(path), "already_existed": existed}),
                          f"Carpeta {'ya existente' if existed else 'creada'}: {path.name}")

    @denied
    def write_text_file(args: dict[str, Any]) -> ToolResult:
        path = guard().check(args["path"], write=True)
        mode = args.get("mode", "create")
        content = args["content"]
        if len(content) > MAX_WRITE:
            return ToolResult.error("Contenido demasiado grande")
        if path.exists() and mode == "create":
            return ToolResult.error(f"{path.name} ya existe. Usa mode 'append' o 'overwrite' (requiere autorización).")
        if path.is_dir():
            return ToolResult.error(f"{path} es una carpeta")
        path.parent.mkdir(parents=True, exist_ok=True)
        with path.open("a" if mode == "append" else "w", encoding="utf-8", newline="") as fh:
            fh.write(content)
        return ToolResult(True, _json({"path": str(path), "mode": mode, "chars": len(content)}),
                          f"{path.name} {'ampliado' if mode == 'append' else 'guardado'}")

    def _transfer(args: dict[str, Any], move: bool) -> ToolResult:
        g = guard()
        src = g.check(args["source"], write=move)
        dst = g.check(args["destination"], write=True)
        if not src.exists():
            return ToolResult.error(f"No existe: {src}")
        if dst.is_dir():
            dst = dst / src.name
            g.check(dst, write=True)
        if dst.exists():
            return ToolResult.error(f"Ya existe {dst}; no se sobrescribe. Elegí otro nombre o destino.")
        if _within(dst, src):
            return ToolResult.error("El destino está dentro del origen")
        dst.parent.mkdir(parents=True, exist_ok=True)
        if move:
            shutil.move(str(src), str(dst))
        elif src.is_dir():
            shutil.copytree(src, dst)
        else:
            shutil.copy2(src, dst)
        verb = "Movido" if move else "Copiado"
        return ToolResult(True, _json({"from": str(src), "to": str(dst)}), f"{verb}: {src.name} → {dst.parent.name or dst}")

    copy_path = denied(lambda a: _transfer(a, move=False))
    move_path = denied(lambda a: _transfer(a, move=True))

    @denied
    def organize_folder(args: dict[str, Any]) -> ToolResult:
        g = guard()
        folder = g.check(args["path"], write=bool(args.get("apply")))
        if not folder.is_dir():
            return ToolResult.error(f"{folder} no es una carpeta")
        plan = organize_plan(folder)
        summary: dict[str, int] = {}
        for step in plan:
            summary[step["group"]] = summary.get(step["group"], 0) + 1
        if not args.get("apply"):
            return ToolResult(True, _json({"folder": str(folder), "applied": False, "moves": len(plan),
                                           "by_group": summary, "plan": plan[:200]}),
                              f"Plan: {len(plan)} archivos en {len(summary)} grupos")
        done, errors = [], []
        for step in plan:
            try:
                dst = g.check(step["to"], write=True)
                dst.parent.mkdir(exist_ok=True)
                if dst.exists():
                    raise FileExistsError(dst)
                shutil.move(step["from"], dst)
                done.append(step)
            except Exception as exc:  # un archivo en uso no detiene el resto
                errors.append({"file": step["from"], "error": str(exc)[:200]})
        return ToolResult(not errors or bool(done),
                          _json({"folder": str(folder), "applied": True, "moved": len(done), "by_group": summary,
                                 "errors": errors, "moves": done[:200]}),
                          f"{len(done)} archivos ordenados" + (f", {len(errors)} con error" if errors else ""))

    @denied
    def delete_path(args: dict[str, Any]) -> ToolResult:
        path = guard().check(args["path"], write=True)
        if not path.exists():
            return ToolResult.error(f"No existe: {path}")
        from send2trash import send2trash

        send2trash(str(path))
        return ToolResult(True, _json({"recycled": str(path)}), f"{path.name} enviado a la Papelera")

    @denied
    def open_path(args: dict[str, Any]) -> ToolResult:
        path = guard().check(args["path"])
        if not path.exists():
            return ToolResult.error(f"No existe: {path}")
        open_default(str(path))
        return ToolResult(True, _json({"opened": str(path)}), f"Abierto: {path.name}")

    def open_url(args: dict[str, Any]) -> ToolResult:
        url = args["url"].strip()
        if not url.lower().startswith(("https://", "http://")):
            return ToolResult.error("Sólo se abren direcciones web http(s)")
        open_default(url)
        return ToolResult(True, _json({"opened": url}), f"Abierto en el navegador: {url[:80]}")

    # ------------------------------------------------------------------ riesgos dinámicos

    def assess_write(args: dict[str, Any]) -> tuple[Risk, str | None]:
        risk, why = assess_paths("path", write=("path",))(args)
        if risk == Risk.FORBIDDEN:
            return risk, why
        if args.get("mode") == "overwrite":
            return Risk.SENSITIVE, "reemplaza el contenido de un archivo existente"
        return Risk.ACTION, None

    def assess_transfer(move: bool):
        def assess(args: dict[str, Any]) -> tuple[Risk, str | None]:
            risk, why = assess_paths("source", "destination", write=("destination",) + (("source",) if move else ()))(args)
            return (risk, why) if risk == Risk.FORBIDDEN else (Risk.ACTION, None)
        return assess

    def assess_organize(args: dict[str, Any]) -> tuple[Risk, str | None]:
        risk, why = assess_paths("path", write=("path",) if args.get("apply") else ())(args)
        if risk == Risk.FORBIDDEN:
            return risk, why
        return (Risk.ACTION, "mueve archivos") if args.get("apply") else (Risk.READ, None)

    def assess_open(args: dict[str, Any]) -> tuple[Risk, str | None]:
        risk, why = assess_paths("path")(args)
        if risk == Risk.FORBIDDEN:
            return risk, why
        if Path(str(args.get("path", ""))).suffix.lower() in EXECUTABLE:
            return Risk.SENSITIVE, "ejecuta un programa o script"
        return Risk.ACTION, None

    def describe_organize(args: dict[str, Any]) -> str:
        try:
            plan = organize_plan(guard().check(args["path"]))
        except Exception:
            return f"Ordenar {args.get('path')}"
        groups: dict[str, int] = {}
        for s in plan:
            groups[s["group"]] = groups.get(s["group"], 0) + 1
        detail = ", ".join(f"{n} → {g}" for g, n in groups.items())
        return f"Ordenar {len(plan)} archivos de {args['path']} en subcarpetas ({detail})"

    def describe_delete(args: dict[str, Any]) -> str:
        try:
            p = guard().check(args["path"], write=True)
            if p.is_dir():
                count = sum(1 for _ in p.rglob("*"))
                return f"Enviar a la Papelera la carpeta {p} ({count} elementos dentro)"
            return f"Enviar a la Papelera el archivo {p} ({_human(p.stat().st_size)})"
        except Exception:
            return f"Enviar a la Papelera {args.get('path')}"

    path_prop = {"type": "string", "minLength": 1, "maxLength": 1000,
                 "description": "Ruta absoluta, relativa a la carpeta del usuario o con alias "
                                "(escritorio/, documentos/, descargas/, imágenes/, música/, videos/)"}

    def obj(props: dict[str, Any], required: tuple[str, ...] = ()) -> dict[str, Any]:
        return {"type": "object", "properties": props, "required": list(required), "additionalProperties": False}

    tools = [
        Tool("list_directory", "computer",
             "Lista el contenido de una carpeta (nombre, tipo, tamaño, fecha). Sin 'path' usa la carpeta del usuario.",
             obj({"path": path_prop, "pattern": {"type": "string", "maxLength": 100, "description": "p. ej. *.pdf"},
                  "include_hidden": {"type": "boolean"}, "limit": {"type": "integer", "minimum": 1, "maximum": 1000}}),
             Risk.READ, list_directory, assess=assess_paths("path")),
        Tool("search_files", "computer",
             "Busca archivos o carpetas por nombre (palabras sueltas, sin importar tildes, o comodines como "
             "*.xlsx) dentro de las carpetas permitidas. Filtra por extensión y antigüedad.",
             obj({"query": {"type": "string", "maxLength": 200}, "root": path_prop,
                  "extensions": {"type": "array", "items": {"type": "string", "maxLength": 12}, "maxItems": 20},
                  "kind": {"type": "string", "enum": ["any", "file", "folder"]},
                  "modified_within_days": {"type": "number", "exclusiveMinimum": 0, "maximum": 36500},
                  "limit": {"type": "integer", "minimum": 1, "maximum": 200}}, ("query",)),
             Risk.READ, search_files, assess=assess_paths("root")),
        Tool("read_text_file", "computer",
             "Lee un archivo de texto (txt, md, csv, código, json...). No lee binarios.",
             obj({"path": path_prop, "max_chars": {"type": "integer", "minimum": 100, "maximum": 200000}}, ("path",)),
             Risk.READ, read_text_file, assess=assess_paths("path")),
        Tool("create_folder", "computer", "Crea una carpeta (y las intermedias que falten).",
             obj({"path": path_prop}, ("path",)), Risk.ACTION, create_folder,
             assess=lambda a: _not_read(assess_paths("path", write=("path",))(a)),
             describe=lambda a: f"Crear la carpeta {a.get('path')}"),
        Tool("write_text_file", "computer",
             "Crea un archivo de texto nuevo (mode 'create'), agrega al final ('append') o reemplaza su contenido "
             "('overwrite', requiere autorización).",
             obj({"path": path_prop, "content": {"type": "string", "maxLength": MAX_WRITE},
                  "mode": {"type": "string", "enum": ["create", "append", "overwrite"]}}, ("path", "content")),
             Risk.ACTION, write_text_file, assess=assess_write,
             describe=lambda a: f"{ {'append': 'Agregar texto a', 'overwrite': 'REEMPLAZAR el contenido de'}.get(a.get('mode'), 'Crear el archivo') } "
                                f"{a.get('path')} ({len(a.get('content', ''))} caracteres)"),
        Tool("copy_path", "computer", "Copia un archivo o carpeta. Si el destino es una carpeta, copia adentro. "
             "Nunca sobrescribe.", obj({"source": path_prop, "destination": path_prop}, ("source", "destination")),
             Risk.ACTION, copy_path, assess=assess_transfer(False),
             describe=lambda a: f"Copiar {a.get('source')} → {a.get('destination')}"),
        Tool("move_path", "computer", "Mueve o renombra un archivo o carpeta. Si el destino es una carpeta existente, "
             "mueve adentro. Nunca sobrescribe.", obj({"source": path_prop, "destination": path_prop},
                                                      ("source", "destination")),
             Risk.ACTION, move_path, assess=assess_transfer(True),
             describe=lambda a: f"Mover {a.get('source')} → {a.get('destination')}"),
        Tool("organize_folder", "computer",
             "Ordena los archivos sueltos de una carpeta en subcarpetas por tipo (Imágenes, Documentos, Videos, "
             "Música, Comprimidos, Instaladores, Código, Otros). Primero llámala sin 'apply' para ver el plan y "
             "mostrárselo al usuario; luego con apply: true.",
             obj({"path": path_prop, "apply": {"type": "boolean"}}, ("path",)),
             Risk.READ, organize_folder, assess=assess_organize, describe=describe_organize),
        Tool("delete_path", "computer",
             "Envía un archivo o carpeta a la Papelera de reciclaje (recuperable). Siempre requiere autorización.",
             obj({"path": path_prop}, ("path",)), Risk.SENSITIVE, delete_path,
             assess=lambda a: _not_read(assess_paths("path", write=("path",))(a)), describe=describe_delete),
        Tool("open_path", "computer",
             "Abre un archivo o carpeta con su aplicación predeterminada (ejecutables requieren autorización).",
             obj({"path": path_prop}, ("path",)), Risk.ACTION, open_path, assess=assess_open,
             describe=lambda a: f"Abrir {a.get('path')}"),
        Tool("open_url", "computer", "Abre una dirección web en el navegador predeterminado.",
             obj({"url": {"type": "string", "minLength": 8, "maxLength": 2000}}, ("url",)), Risk.ACTION, open_url,
             describe=lambda a: f"Abrir en el navegador {a.get('url')}"),
    ]
    for tool in tools:
        registry.register(tool)


def _not_read(result: tuple[Risk, str | None]) -> tuple[Risk, str | None]:
    return result if result[0] == Risk.FORBIDDEN else (Risk.READ, None)


def _within(path: Path, root: Path) -> bool:
    try:
        path.resolve().relative_to(root.resolve())
        return True
    except ValueError:
        return False
