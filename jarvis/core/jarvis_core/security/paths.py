"""Guardia de rutas para las herramientas de archivos.

* Sólo se opera dentro de las **carpetas permitidas** (por defecto, la carpeta del
  usuario sin ``AppData``; se amplía en Configuración).
* Rutas de credenciales, llaves y datos de navegadores están **prohibidas** siempre,
  aunque estén dentro de una carpeta permitida.
* Nadie (ni Claude) puede escribir en la configuración ni en los datos de JARVIS: un
  agente no puede modificar sus propios permisos.
* Las rutas se resuelven (``..``, enlaces simbólicos) antes de comprobar.
"""

from __future__ import annotations

import os
import re
from pathlib import Path

from ..platform import FOLDER_ALIASES, known_folders, normalize

# Segmentos de ruta que contienen secretos (comparación sin mayúsculas).
_FORBIDDEN_DIRS = [
    ("appdata", "roaming", "microsoft", "credentials"),
    ("appdata", "local", "microsoft", "credentials"),
    ("appdata", "roaming", "microsoft", "protect"),
    ("appdata", "local", "microsoft", "vault"),
    ("appdata", "roaming", "microsoft", "crypto"),
    (".ssh",), (".gnupg",), (".aws",), (".azure",), (".kube",), (".docker",),
    (".config", "gcloud"), (".password-store",),
    ("appdata", "roaming", "mozilla", "firefox", "profiles"),
    ("appdata", "local", "google", "chrome", "user data"),
    ("appdata", "local", "microsoft", "edge", "user data"),
    ("appdata", "local", "bravesoftware"),
    ("appdata", "roaming", "opera software"),
    ("windows", "system32", "config"),
]
_FORBIDDEN_FILES = re.compile(
    r"^(\.env(\..*)?|\.netrc|\.npmrc|\.pypirc|\.git-credentials|id_(rsa|dsa|ecdsa|ed25519)(\.pub)?|"
    r"known_hosts|.*\.(kdbx|kdb|pem|key|pfx|p12|ppk|keychain|jks|gpg|asc)|"
    r"login data|cookies|local state|web data|key\d\.db|logins\.json|ntuser\.dat.*|sam|security|system)$",
    re.IGNORECASE,
)


class PathDenied(PermissionError):
    def __init__(self, message: str, *, forbidden: bool) -> None:
        super().__init__(message)
        self.forbidden = forbidden  # True: secreto/sistema; False: fuera de las carpetas permitidas


def _parts(p: Path) -> list[str]:
    return [x.lower() for x in p.parts]


def _contains(parts: list[str], seq: tuple[str, ...]) -> bool:
    n = len(seq)
    return any(tuple(parts[i:i + n]) == seq for i in range(len(parts) - n + 1))


def _within(path: Path, root: Path) -> bool:
    try:
        path.relative_to(root)
        return True
    except ValueError:
        return False


class PathGuard:
    def __init__(self, allowed_roots: list[str], protected: list[Path], home: Path | None = None) -> None:
        self.home = (home or Path.home()).resolve()
        roots = [Path(os.path.expandvars(os.path.expanduser(r))) for r in allowed_roots]
        self.roots = [r.resolve() for r in roots] if roots else [self.home]
        self.default_roots = not roots
        self.protected = [p.resolve() for p in protected]
        self._folders: dict[str, Path] | None = None

    @property
    def folders(self) -> dict[str, Path]:
        if self._folders is None:
            self._folders = known_folders()
        return self._folders

    def expand(self, raw: str) -> Path:
        """Interpreta la ruta que pide el usuario: alias ("escritorio/x"), ``~``, variables y relativas."""
        text = raw.strip().strip('"').strip("'")
        if not text:
            raise PathDenied("Ruta vacía", forbidden=False)
        first, _, rest = text.replace("\\", "/").partition("/")
        alias = normalize(first)
        for key, names in FOLDER_ALIASES.items():
            if alias in {normalize(n) for n in names}:
                base = self.folders[key]
                return (base / rest) if rest else base
        p = Path(os.path.expandvars(os.path.expanduser(text)))
        return p if p.is_absolute() else self.home / p

    def check(self, raw: str | Path, *, write: bool = False) -> Path:
        path = (raw if isinstance(raw, Path) else self.expand(raw)).resolve()
        parts = _parts(path)
        for seq in _FORBIDDEN_DIRS:
            if _contains(parts, seq):
                raise PathDenied(f"{path} contiene credenciales o datos privados: acceso prohibido", forbidden=True)
        if _FORBIDDEN_FILES.match(path.name):
            raise PathDenied(f"{path.name} puede contener contraseñas o llaves: acceso prohibido", forbidden=True)
        for prot in self.protected:
            if write and (_within(path, prot) or _within(prot, path)):
                raise PathDenied("JARVIS no puede modificar su propia configuración ni sus datos", forbidden=True)
        if not any(_within(path, r) for r in self.roots):
            raise PathDenied(
                f"{path} está fuera de las carpetas permitidas ({', '.join(map(str, self.roots))}). "
                "Se pueden agregar más en Configuración → Archivos.",
                forbidden=True,
            )
        if self.default_roots and len(parts) > len(_parts(self.home)) and parts[len(_parts(self.home))] == "appdata":
            raise PathDenied("AppData no está entre las carpetas permitidas por defecto", forbidden=True)
        if write and path in self.roots:
            raise PathDenied("No se modifica la carpeta raíz permitida en sí", forbidden=True)
        return path

    def is_hidden_noise(self, name: str) -> bool:
        return name.startswith(".") or name.lower() in _SKIP_DIRS


_SKIP_DIRS = {"node_modules", "__pycache__", "appdata", "$recycle.bin", "system volume information", ".git", ".venv",
              "venv", "site-packages", "onedrivetemp"}
