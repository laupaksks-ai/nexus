"""Agente Developer — asistencia de programación sobre los proyectos del usuario.

Sólo lectura: entender un proyecto (estructura, lenguajes, scripts, README), buscar
en el código, leer rangos de líneas numeradas y consultar el estado de git. Para
escribir se usan las herramientas de archivos del agente Computer, que piden
autorización antes de reemplazar contenido.

Todo pasa por :class:`~jarvis_core.security.paths.PathGuard`: los archivos con
secretos (``.env``, llaves, ``.ssh``…) nunca se leen ni se buscan. ``git`` se ejecuta
sin shell, con un tiempo límite y con *hooks* y *fsmonitor* desactivados, para que un
repositorio descargado no pueda ejecutar comandos a través de su configuración.
"""

from __future__ import annotations

import fnmatch
import json
import os
import re
import shutil
import subprocess
import sys
import time
import tomllib
from collections import Counter
from pathlib import Path
from typing import Any

from ..security.paths import PathDenied, PathGuard
from ..services import Services
from .base import Risk, Tool, ToolRegistry, ToolResult
from .files import path_guard

LANGUAGES = {
    ".py": "Python", ".ipynb": "Jupyter", ".js": "JavaScript", ".mjs": "JavaScript", ".cjs": "JavaScript",
    ".jsx": "JavaScript", ".ts": "TypeScript", ".tsx": "TypeScript", ".html": "HTML", ".css": "CSS",
    ".scss": "SCSS", ".vue": "Vue", ".svelte": "Svelte", ".java": "Java", ".kt": "Kotlin", ".c": "C",
    ".h": "C/C++", ".cpp": "C++", ".hpp": "C++", ".cs": "C#", ".go": "Go", ".rs": "Rust", ".php": "PHP",
    ".rb": "Ruby", ".swift": "Swift", ".dart": "Dart", ".sql": "SQL", ".sh": "Shell", ".ps1": "PowerShell",
    ".bat": "Batch", ".lua": "Lua", ".r": "R",
}
TEXT_EXTS = set(LANGUAGES) | {".md", ".txt", ".json", ".yml", ".yaml", ".toml", ".ini", ".cfg", ".xml", ".csv",
                              ".gradle", ".properties", ".env.example", ".gitignore", ".dockerfile", ".lock"}
TEXT_NAMES = {"dockerfile", "makefile", "procfile", "readme", "license", "gemfile", "rakefile"}
MANIFESTS = ("package.json", "pyproject.toml", "requirements.txt", "setup.py", "Cargo.toml", "go.mod", "pom.xml",
             "build.gradle", "build.gradle.kts", "composer.json", "Gemfile", "pubspec.yaml", "Dockerfile",
             "docker-compose.yml", "Makefile")
SKIP_DIRS = {"node_modules", "__pycache__", ".git", ".venv", "venv", "env", "dist", "build", "out", ".next",
             "target", "bin", "obj", ".idea", ".vscode", "coverage", ".pytest_cache", ".mypy_cache", "vendor",
             ".gradle", ".dart_tool", "site-packages"}
MAX_FILE = 1_000_000
WALK_MAX_FILES = 30_000
SEARCH_MAX_SECONDS = 8.0
MAX_LINES = 400
GIT_TIMEOUT = 10


def _json(data: Any) -> str:
    return json.dumps(data, ensure_ascii=False, default=str)


def is_text_file(p: Path) -> bool:
    return p.suffix.lower() in TEXT_EXTS or p.name.lower() in TEXT_NAMES


def walk_files(root: Path, guard: PathGuard, *, deadline: float | None = None):
    """Archivos de un proyecto sin dependencias, compilados ni ocultos; omite los prohibidos."""
    seen = 0
    for dirpath, dirnames, filenames in os.walk(root):
        dirnames[:] = sorted(d for d in dirnames if d.lower() not in SKIP_DIRS and not d.startswith("."))
        for name in sorted(filenames):
            seen += 1
            if seen > WALK_MAX_FILES or (deadline is not None and time.monotonic() > deadline):
                return
            p = Path(dirpath) / name
            try:
                guard.check(p)
            except PathDenied:
                continue
            yield p


def read_text(p: Path) -> str | None:
    try:
        raw = p.read_bytes()[:MAX_FILE]
    except OSError:
        return None
    if b"\x00" in raw[:8192]:
        return None
    for enc in ("utf-8-sig", "cp1252"):
        try:
            return raw.decode(enc)
        except UnicodeDecodeError:
            continue
    return raw.decode("latin-1")


def manifest_summary(p: Path) -> dict[str, Any]:
    """Datos útiles de un manifiesto, sin copiar el archivo entero."""
    info: dict[str, Any] = {"file": p.name}
    text = read_text(p) or ""
    try:
        if p.name == "package.json":
            data = json.loads(text)
            info.update(name=data.get("name"), scripts=data.get("scripts") or {},
                        dependencies=sorted((data.get("dependencies") or {}))[:40],
                        dev_dependencies=len(data.get("devDependencies") or {}))
        elif p.name == "pyproject.toml":
            data = tomllib.loads(text)
            proj = data.get("project") or data.get("tool", {}).get("poetry") or {}
            info.update(name=proj.get("name"), requires_python=proj.get("requires-python"),
                        dependencies=[str(d) for d in (proj.get("dependencies") or [])][:40],
                        scripts=proj.get("scripts") or {})
        elif p.name == "requirements.txt":
            info["dependencies"] = [ln.strip() for ln in text.splitlines()
                                    if ln.strip() and not ln.lstrip().startswith(("#", "-"))][:40]
        else:
            info["head"] = "\n".join(text.splitlines()[:15])
    except (ValueError, tomllib.TOMLDecodeError) as exc:
        info["error"] = f"no se pudo interpretar: {exc}"
    return info


def tree(root: Path, depth: int = 2, limit: int = 120) -> list[str]:
    out: list[str] = []

    def visit(folder: Path, level: int) -> None:
        try:
            entries = sorted(folder.iterdir(), key=lambda x: (not x.is_dir(), x.name.lower()))
        except OSError:
            return
        for e in entries:
            if len(out) >= limit:
                return
            if e.name.startswith(".") and e.name not in {".github", ".gitignore"}:
                continue
            if e.is_dir():
                skipped = e.name.lower() in SKIP_DIRS
                out.append("  " * level + e.name + "/" + (" (omitida)" if skipped else ""))
                if not skipped and level + 1 < depth:
                    visit(e, level + 1)
            else:
                out.append("  " * level + e.name)

    visit(root, 0)
    if len(out) >= limit:
        out.append("…")
    return out


def find_repo(path: Path) -> Path | None:
    for p in (path, *path.parents):
        if (p / ".git").exists():
            return p
    return None


def git(repo: Path, *args: str) -> tuple[bool, str]:
    exe = shutil.which("git")
    if exe is None:
        return False, "git no está instalado"
    cmd = [exe, "-c", "core.fsmonitor=false", "-c", "core.hooksPath=" + os.devnull, "-c", "core.pager=cat",
           "-c", "color.ui=false", "-C", str(repo), *args]
    env = {**os.environ, "GIT_OPTIONAL_LOCKS": "0", "GIT_TERMINAL_PROMPT": "0", "LC_ALL": "C"}
    flags = subprocess.CREATE_NO_WINDOW if sys.platform == "win32" else 0
    try:
        proc = subprocess.run(cmd, capture_output=True, timeout=GIT_TIMEOUT, env=env, creationflags=flags,
                              stdin=subprocess.DEVNULL)
    except subprocess.TimeoutExpired:
        return False, "git tardó demasiado"
    except OSError as exc:
        return False, f"no se pudo ejecutar git: {exc}"
    out = proc.stdout.decode("utf-8", "replace")
    if proc.returncode != 0:
        return False, (proc.stderr.decode("utf-8", "replace").strip() or out.strip())[:500]
    return True, out


def register(registry: ToolRegistry, services: Services) -> None:
    def guard() -> PathGuard:
        return path_guard(services)

    def guarded(fn):
        def wrapper(args: dict[str, Any]) -> ToolResult:
            try:
                return fn(args)
            except PathDenied as exc:
                return ToolResult.error(str(exc))
            except OSError as exc:
                return ToolResult.error(f"Error del sistema de archivos: {exc}")
        return wrapper

    def assess_path(args: dict[str, Any]) -> tuple[Risk, str | None]:
        try:
            guard().check(args.get("path", ""))
        except PathDenied as exc:
            return Risk.FORBIDDEN, str(exc)
        return Risk.READ, None

    def folder_arg(args: dict[str, Any]) -> tuple[PathGuard, Path]:
        g = guard()
        root = g.check(args["path"])
        if not root.is_dir():
            raise PathDenied(f"{root} no es una carpeta")
        return g, root

    @guarded
    def project_overview(args: dict[str, Any]) -> ToolResult:
        g, root = folder_arg(args)
        langs: Counter[str] = Counter()
        files = 0
        for p in walk_files(root, g, deadline=time.monotonic() + SEARCH_MAX_SECONDS):
            files += 1
            lang = LANGUAGES.get(p.suffix.lower())
            if lang:
                langs[lang] += 1
        manifests = [manifest_summary(root / m) for m in MANIFESTS if (root / m).is_file()]
        readme = next((root / n for n in ("README.md", "README.rst", "README.txt", "README", "readme.md")
                       if (root / n).is_file()), None)
        repo = find_repo(root)
        payload = {
            "path": str(root),
            "files_scanned": files,
            "languages": dict(langs.most_common(8)),
            "manifests": manifests,
            "readme": (read_text(readme) or "")[:3000] if readme else None,
            "git_repository": str(repo) if repo else None,
            "tree": tree(root, depth=args.get("depth", 2)),
        }
        main = ", ".join(k for k, _ in langs.most_common(3)) or "sin código reconocido"
        return ToolResult(True, _json(payload), f"{root.name}: {files} archivos · {main}")

    @guarded
    def search_code(args: dict[str, Any]) -> ToolResult:
        g, root = folder_arg(args)
        query = args["query"]
        flags = 0 if args.get("case_sensitive") else re.IGNORECASE
        try:
            rx = re.compile(query if args.get("regex") else re.escape(query), flags)
        except re.error as exc:
            return ToolResult.error(f"Expresión regular inválida: {exc}")
        pattern = args.get("glob")
        limit = args.get("max_results", 80)
        deadline = time.monotonic() + SEARCH_MAX_SECONDS
        matches: list[dict[str, Any]] = []
        files_with = 0
        complete = True
        for p in walk_files(root, g, deadline=deadline):
            if pattern and not fnmatch.fnmatch(p.name.lower(), pattern.lower()):
                continue
            if not pattern and not is_text_file(p):
                continue
            try:
                if p.stat().st_size > MAX_FILE:
                    continue
            except OSError:
                continue
            text = read_text(p)
            if text is None:
                continue
            hit = False
            for n, line in enumerate(text.splitlines(), 1):
                if rx.search(line):
                    hit = True
                    matches.append({"path": str(p.relative_to(root)), "line": n, "text": line.strip()[:240]})
                    if len(matches) >= limit:
                        break
            files_with += hit
            if len(matches) >= limit:
                complete = False
                break
        if time.monotonic() > deadline:
            complete = False
        payload = {"root": str(root), "query": query, "matches": matches, "files_with_matches": files_with,
                   "complete": complete}
        return ToolResult(True, _json(payload),
                          f"{len(matches)} coincidencias en {files_with} archivos" + ("" if complete else " (parcial)"))

    @guarded
    def read_code_lines(args: dict[str, Any]) -> ToolResult:
        path = guard().check(args["path"])
        if not path.is_file():
            return ToolResult.error(f"{path} no es un archivo")
        if path.stat().st_size > MAX_FILE * 5:
            return ToolResult.error("El archivo es demasiado grande para leerlo por líneas")
        text = read_text(path)
        if text is None:
            return ToolResult.error("Es un archivo binario")
        lines = text.splitlines()
        start = max(1, args.get("start", 1))
        end = min(len(lines), args.get("end", start + 199), start + MAX_LINES - 1)
        if start > len(lines):
            return ToolResult.error(f"El archivo tiene {len(lines)} líneas")
        width = len(str(end))
        body = "\n".join(f"{n:>{width}}  {lines[n - 1]}" for n in range(start, end + 1))
        payload = {"path": str(path), "total_lines": len(lines), "start": start, "end": end, "content": body}
        return ToolResult(True, _json(payload), f"{path.name} líneas {start}–{end} de {len(lines)}")

    @guarded
    def git_status(args: dict[str, Any]) -> ToolResult:
        g = guard()
        start = g.check(args["path"])
        repo = find_repo(start if start.is_dir() else start.parent)
        if repo is None:
            return ToolResult.error(f"{start} no está dentro de un repositorio git")
        g.check(repo)  # el repositorio entero debe estar dentro de las carpetas permitidas
        ok, status = git(repo, "status", "--porcelain=v1", "--branch")
        if not ok:
            return ToolResult.error(f"git status falló: {status}")
        n = args.get("log", 10)
        _, log = git(repo, "log", f"-n{n}", "--date=short", "--pretty=format:%h|%ad|%an|%s")
        _, diffstat = git(repo, "diff", "--no-ext-diff", "--no-textconv", "--stat", "HEAD")
        lines = status.splitlines()
        branch = lines[0][3:] if lines and lines[0].startswith("##") else None
        changes = [{"status": ln[:2].strip(), "path": ln[3:]} for ln in lines[1:]][:200]
        commits = [dict(zip(("hash", "date", "author", "subject"), ln.split("|", 3), strict=False))
                   for ln in log.splitlines() if ln]
        payload = {"repository": str(repo), "branch": branch, "changes": changes, "recent_commits": commits,
                   "diff_stat": diffstat.strip()[-3000:]}
        return ToolResult(True, _json(payload), f"{repo.name} · {branch or '?'} · {len(changes)} cambios")

    path_prop = {"type": "string", "description": "Ruta (acepta alias como 'documentos' o '~')."}
    for tool in (
        Tool("project_overview", "developer",
             "Resume un proyecto de software: lenguajes, manifiestos (dependencias y scripts), README, árbol de "
             "carpetas y si es un repositorio git. Es el primer paso antes de ayudar con un proyecto.",
             {"type": "object", "properties": {"path": path_prop,
                                               "depth": {"type": "integer", "minimum": 1, "maximum": 4}},
              "required": ["path"], "additionalProperties": False},
             Risk.READ, project_overview, assess=assess_path),
        Tool("search_code", "developer",
             "Busca texto o una expresión regular en los archivos de un proyecto (omite dependencias, compilados y "
             "archivos con secretos). Devuelve ruta relativa, número de línea y la línea.",
             {"type": "object", "properties": {
                 "path": path_prop, "query": {"type": "string", "minLength": 1, "maxLength": 300},
                 "regex": {"type": "boolean"}, "case_sensitive": {"type": "boolean"},
                 "glob": {"type": "string", "description": "Filtro de nombre, p. ej. '*.py'."},
                 "max_results": {"type": "integer", "minimum": 1, "maximum": 300}},
              "required": ["path", "query"], "additionalProperties": False},
             Risk.READ, search_code, assess=assess_path),
        Tool("read_code_lines", "developer",
             f"Lee un rango de líneas numeradas de un archivo de código (máx. {MAX_LINES} por llamada).",
             {"type": "object", "properties": {
                 "path": path_prop, "start": {"type": "integer", "minimum": 1},
                 "end": {"type": "integer", "minimum": 1}},
              "required": ["path"], "additionalProperties": False},
             Risk.READ, read_code_lines, assess=assess_path),
        Tool("git_status", "developer",
             "Estado de un repositorio git: rama, archivos modificados, últimos commits y resumen de cambios. "
             "Sólo lectura.",
             {"type": "object", "properties": {"path": path_prop,
                                               "log": {"type": "integer", "minimum": 1, "maximum": 50}},
              "required": ["path"], "additionalProperties": False},
             Risk.READ, git_status, assess=assess_path),
    ):
        registry.register(tool)
