"""Configuración estática del núcleo.

Dos niveles:

* **Archivo TOML** (`jarvis.toml`): puerto, rutas, logs. Lo edita el usuario o el
  instalador; nunca contiene secretos. Ver ``config/jarvis.example.toml``.
* **Ajustes de ejecución** (modelo, nivel de autonomía, agentes...): los cambia la
  interfaz y se guardan en SQLite (ver :mod:`jarvis_core.storage.settings`).

Ubicaciones por defecto:

* Windows: ``%APPDATA%\\JARVIS\\jarvis.toml`` y datos en ``%LOCALAPPDATA%\\JARVIS``.
* Otros sistemas (desarrollo): ``~/.config/jarvis`` y ``~/.local/share/jarvis``.
* ``JARVIS_HOME`` reemplaza ambas por una única carpeta (útil para pruebas).
"""

from __future__ import annotations

import os
import sys
import tomllib
from dataclasses import dataclass, field
from pathlib import Path

DEFAULT_PORT = 8765


def _default_dirs() -> tuple[Path, Path]:
    home_override = os.environ.get("JARVIS_HOME")
    if home_override:
        base = Path(home_override)
        return base, base
    if sys.platform == "win32":
        roaming = Path(os.environ.get("APPDATA", Path.home() / "AppData" / "Roaming"))
        local = Path(os.environ.get("LOCALAPPDATA", Path.home() / "AppData" / "Local"))
        return roaming / "JARVIS", local / "JARVIS"
    config = Path(os.environ.get("XDG_CONFIG_HOME", Path.home() / ".config")) / "jarvis"
    data = Path(os.environ.get("XDG_DATA_HOME", Path.home() / ".local" / "share")) / "jarvis"
    return config, data


@dataclass(frozen=True)
class Config:
    config_dir: Path
    data_dir: Path
    host: str = "127.0.0.1"
    port: int = DEFAULT_PORT
    log_level: str = "INFO"
    confirmation_timeout_s: int = 120
    max_tool_rounds: int = 20
    scheduler_poll_s: float = 30
    allowed_origins: tuple[str, ...] = field(
        default_factory=lambda: ("http://localhost:5173", "http://127.0.0.1:5173", "app://jarvis", "null")
    )

    @property
    def db_path(self) -> Path:
        return self.data_dir / "jarvis.db"

    @property
    def log_path(self) -> Path:
        return self.data_dir / "logs" / "core.log"


class ConfigError(ValueError):
    pass


def load_config(path: Path | None = None) -> Config:
    """Carga la configuración. Valores ausentes usan los predeterminados."""
    config_dir, data_dir = _default_dirs()
    path = path or Path(os.environ.get("JARVIS_CONFIG", config_dir / "jarvis.toml"))

    raw: dict = {}
    if path.exists():
        try:
            raw = tomllib.loads(path.read_text(encoding="utf-8"))
        except tomllib.TOMLDecodeError as exc:
            raise ConfigError(f"{path}: TOML inválido: {exc}") from exc

    core = raw.get("core", {})
    paths = raw.get("paths", {})
    security = raw.get("security", {})

    host = str(core.get("host", "127.0.0.1"))
    if host not in ("127.0.0.1", "localhost", "::1"):
        # El núcleo controla la máquina: nunca debe quedar expuesto en la red.
        raise ConfigError("core.host debe ser una dirección local (127.0.0.1)")

    port = int(os.environ.get("JARVIS_PORT", core.get("port", DEFAULT_PORT)))
    if not 1024 <= port <= 65535:
        raise ConfigError("core.port debe estar entre 1024 y 65535")

    timeout = int(security.get("confirmation_timeout_s", 120))
    rounds = int(security.get("max_tool_rounds", 20))
    if timeout < 5 or rounds < 1:
        raise ConfigError("security.confirmation_timeout_s >= 5 y security.max_tool_rounds >= 1")

    origins = core.get("allowed_origins")
    kwargs = {}
    if origins:
        kwargs["allowed_origins"] = tuple(str(o) for o in origins)

    return Config(
        config_dir=Path(paths.get("config_dir", config_dir)),
        data_dir=Path(paths.get("data_dir", data_dir)),
        host="127.0.0.1" if host == "localhost" else host,
        port=port,
        log_level=str(core.get("log_level", "INFO")).upper(),
        confirmation_timeout_s=timeout,
        max_tool_rounds=rounds,
        **kwargs,
    )
