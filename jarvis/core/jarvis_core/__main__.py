"""Punto de entrada: ``python -m jarvis_core``.

La aplicación de escritorio arranca este proceso con ``JARVIS_SESSION_TOKEN`` y
``JARVIS_PORT``. Para desarrollo sin Electron se puede ejecutar a mano; si no hay
token se genera uno y se imprime una única vez en la consola.
"""

from __future__ import annotations

import argparse
import logging
import logging.handlers
import os
import secrets
import sys
import threading
import time

import psutil
import uvicorn

from .config import ConfigError, load_config
from .server import create_app


def _setup_logging(level: str, path) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    handlers: list[logging.Handler] = [
        logging.handlers.RotatingFileHandler(path, maxBytes=2_000_000, backupCount=3, encoding="utf-8"),
        logging.StreamHandler(sys.stderr),
    ]
    logging.basicConfig(level=level, handlers=handlers,
                        format="%(asctime)s %(levelname)s %(name)s: %(message)s")
    # httpx registra URLs de peticiones; no hace falta en INFO.
    logging.getLogger("httpx").setLevel(logging.WARNING)


def _watch_parent(pid: int) -> None:
    """Si la aplicación de escritorio muere sin avisar, el núcleo no queda huérfano."""

    def loop() -> None:
        while psutil.pid_exists(pid):
            time.sleep(2)
        logging.getLogger(__name__).warning("La aplicación de escritorio terminó; cerrando el núcleo")
        os._exit(0)

    threading.Thread(target=loop, name="parent-watchdog", daemon=True).start()


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(prog="jarvis-core", description="Núcleo de J.A.R.V.I.S.")
    parser.add_argument("--port", type=int, help="puerto local (por defecto 8765)")
    args = parser.parse_args(argv)
    if args.port:
        os.environ["JARVIS_PORT"] = str(args.port)

    try:
        config = load_config()
    except ConfigError as exc:
        print(f"Configuración inválida: {exc}", file=sys.stderr)
        return 2

    _setup_logging(config.log_level, config.log_path)
    token = os.environ.pop("JARVIS_SESSION_TOKEN", "") or ""
    if not token:
        token = secrets.token_urlsafe(32)
        print(f"JARVIS_SESSION_TOKEN={token}", flush=True)

    parent = os.environ.get("JARVIS_PARENT_PID", "")
    if parent.isdigit():
        _watch_parent(int(parent))

    app = create_app(config, token)
    uvicorn.run(app, host=config.host, port=config.port, log_level="warning", ws_max_size=1_000_000)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
