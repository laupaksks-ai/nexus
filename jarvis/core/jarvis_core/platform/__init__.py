"""Capa de plataforma: lo que depende del sistema operativo.

JARVIS apunta a Windows 10/11. En otros sistemas (desarrollo, CI) las funciones de
archivos siguen disponibles y las de escritorio (ventanas, teclado, volumen) no se
registran, para no ofrecerle a Claude capacidades que no existen.
"""

from __future__ import annotations

import json
import os
import subprocess
import sys
import threading
import time
import unicodedata
from difflib import SequenceMatcher
from pathlib import Path

IS_WINDOWS = sys.platform == "win32"
CREATE_NO_WINDOW = 0x08000000

FOLDER_ALIASES = {
    "desktop": ("escritorio", "desktop"),
    "documents": ("documentos", "documents", "mis documentos"),
    "downloads": ("descargas", "downloads"),
    "pictures": ("imagenes", "imágenes", "fotos", "pictures"),
    "music": ("musica", "música", "music"),
    "videos": ("videos", "vídeos"),
}
_FALLBACK = {"desktop": "Desktop", "documents": "Documents", "downloads": "Downloads",
             "pictures": "Pictures", "music": "Music", "videos": "Videos"}


def desktop_api():
    """Módulo Win32 o ``None`` si no estamos en Windows."""
    if not IS_WINDOWS:
        return None
    from . import win

    return win


def known_folders() -> dict[str, Path]:
    home = Path.home()
    win = desktop_api()
    out: dict[str, Path] = {}
    for key, fallback in _FALLBACK.items():
        path = None
        if win is not None:
            try:
                path = win.known_folder(key)
            except Exception:
                path = None
        out[key] = Path(path) if path else home / fallback
    return out


def normalize(text: str) -> str:
    text = unicodedata.normalize("NFKD", text.strip().lower())
    return " ".join("".join(c for c in text if not unicodedata.combining(c)).split())


def open_default(target: str) -> None:
    """Abre un archivo, carpeta o URL con la aplicación predeterminada."""
    if IS_WINDOWS:
        os.startfile(target)  # type: ignore[attr-defined]  # noqa: S606
    elif sys.platform == "darwin":
        subprocess.Popen(["open", target])  # noqa: S603,S607
    else:
        subprocess.Popen(["xdg-open", target], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)  # noqa: S603,S607


# ---------------------------------------------------------------- catálogo de aplicaciones


class AppCatalog:
    """Aplicaciones instaladas: menú Inicio (incluye UWP) y *App Paths* del registro.

    ``Get-StartApps`` tarda ~1 s: se consulta en segundo plano y se cachea 10 minutos.
    """

    TTL_S = 600

    def __init__(self) -> None:
        self._apps: list[dict[str, str]] = []
        self._loaded_at = 0.0
        self._lock = threading.Lock()

    def _load(self) -> list[dict[str, str]]:
        apps: list[dict[str, str]] = []
        if not IS_WINDOWS:
            return apps
        try:
            out = subprocess.run(  # noqa: S603
                ["powershell.exe", "-NoProfile", "-NonInteractive", "-Command",
                 "[Console]::OutputEncoding=[Text.Encoding]::UTF8; Get-StartApps | ConvertTo-Json -Compress"],
                capture_output=True, timeout=20, creationflags=CREATE_NO_WINDOW,
            )
            data = json.loads(out.stdout.decode("utf-8", "replace") or "[]")
            if isinstance(data, dict):
                data = [data]
            apps += [{"name": d["Name"], "id": d["AppID"], "kind": "start"} for d in data if d.get("Name")]
        except Exception:
            pass
        try:
            import winreg

            for hive in (winreg.HKEY_CURRENT_USER, winreg.HKEY_LOCAL_MACHINE):
                try:
                    key = winreg.OpenKey(hive, r"SOFTWARE\Microsoft\Windows\CurrentVersion\App Paths")
                except OSError:
                    continue
                for i in range(winreg.QueryInfoKey(key)[0]):
                    exe = winreg.EnumKey(key, i)
                    try:
                        path = winreg.QueryValue(key, exe)
                    except OSError:
                        continue
                    if path:
                        apps.append({"name": exe.removesuffix(".exe"), "id": path.strip('"'), "kind": "exe"})
        except Exception:
            pass
        return apps

    def apps(self) -> list[dict[str, str]]:
        with self._lock:
            if not self._apps or time.monotonic() - self._loaded_at > self.TTL_S:
                self._apps = self._load()
                self._loaded_at = time.monotonic()
            return list(self._apps)

    def set_apps(self, apps: list[dict[str, str]]) -> None:  # pruebas
        with self._lock:
            self._apps, self._loaded_at = list(apps), time.monotonic()


def match_apps(query: str, apps: list[dict[str, str]], limit: int = 5) -> list[tuple[float, dict[str, str]]]:
    """Ordena aplicaciones por parecido con el nombre pedido (insensible a tildes)."""
    q = normalize(query)
    if not q:
        return []
    scored = []
    for app in apps:
        name = normalize(app["name"])
        if name == q:
            score = 1.0
        elif name.startswith(q) or q.startswith(name) and len(name) >= 4:
            score = 0.9
        elif all(w in name.split() for w in q.split()):
            score = 0.85
        elif q in name:
            score = 0.75
        else:
            score = SequenceMatcher(None, q, name).ratio() * 0.8
        if score >= 0.55:
            scored.append((round(score, 3), app))
    scored.sort(key=lambda s: (-s[0], len(s[1]["name"])))
    seen, out = set(), []
    for score, app in scored:
        if app["name"].lower() not in seen:
            seen.add(app["name"].lower())
            out.append((score, app))
    return out[:limit]


def launch_app(app: dict[str, str]) -> None:
    if not IS_WINDOWS:
        raise OSError("Abrir aplicaciones sólo está disponible en Windows")
    if app["kind"] == "start":
        subprocess.Popen(["explorer.exe", f"shell:AppsFolder\\{app['id']}"], creationflags=CREATE_NO_WINDOW)  # noqa: S603,S607
    else:
        os.startfile(app["id"])  # type: ignore[attr-defined]  # noqa: S606
