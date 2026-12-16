"""Agente Computer — aplicaciones, ventanas, teclado, mouse, volumen, procesos y comandos.

Las herramientas de escritorio sólo se registran en Windows. Reglas de riesgo:

* abrir apps, cambiar de ventana, escribir, atajos, mouse, volumen: ``action``;
* Enter (o texto con salto de línea) en apps de mensajería, correo o navegadores:
  ``sensitive`` — puede **enviar un mensaje** o confirmar una compra;
* forzar el cierre de un proceso: ``sensitive``; procesos críticos de Windows o el
  propio JARVIS: ``forbidden``;
* comandos: sólo los **autorizados** en Configuración, sin shell; los no marcados como
  seguros (o con palabras destructivas) piden autorización;
* ``request_authorization``: Claude lo usa antes del paso irreversible de un flujo
  (enviar, publicar, pagar) que se hace con clics; siempre pregunta.
"""

from __future__ import annotations

import json
import os
import re
import subprocess
import time
from typing import Any

import psutil

from ..platform import IS_WINDOWS, AppCatalog, desktop_api, launch_app, match_apps, normalize, open_default
from ..platform.keys import KeyComboError, is_submit, parse_combo
from ..services import Services
from .base import Risk, Tool, ToolRegistry, ToolResult

# Procesos que no se cierran nunca (dejarían Windows inestable o sin sesión).
PROTECTED_PROCESSES = {
    "system", "idle", "registry", "smss.exe", "csrss.exe", "wininit.exe", "winlogon.exe", "services.exe",
    "lsass.exe", "lsaiso.exe", "svchost.exe", "fontdrvhost.exe", "dwm.exe", "memcompression", "secure system",
    "msmpeng.exe", "securityhealthservice.exe", "sgrmbroker.exe", "spoolsv.exe", "wudfhost.exe",
    "init", "systemd", "launchd", "kernel_task",
}
# Apps donde Enter puede enviar un mensaje, publicar o confirmar un pago.
SUBMIT_SENSITIVE_APPS = {
    "whatsapp", "telegram", "discord", "slack", "teams", "ms-teams", "outlook", "olk", "thunderbird", "signal",
    "skype", "messenger", "zoom", "chrome", "msedge", "firefox", "brave", "opera", "vivaldi", "mail", "hxoutlook",
}
DESTRUCTIVE = re.compile(
    r"(^|[\s/\\])(del|erase|rd|rmdir|rm|format|diskpart|shutdown|reg|bcdedit|cipher|vssadmin|takeown|icacls|"
    r"remove-item|stop-computer|restart-computer|clear-disk|format-volume|set-mppreference)(\.exe)?($|\s)|"
    r"\s/s\b|-recurse|-force",
    re.IGNORECASE,
)
MAX_OUTPUT = 8000


def _json(data: Any) -> str:
    return json.dumps(data, ensure_ascii=False, default=str)


def _proc_name(pid: int) -> str:
    try:
        return psutil.Process(pid).name()
    except psutil.Error:
        return "?"


def _protected_pids() -> set[int]:
    me = os.getpid()
    pids = {me}
    try:
        pids.update(p.pid for p in psutil.Process(me).parents())
        pids.update(c.pid for c in psutil.Process(me).children(recursive=True))
    except psutil.Error:
        pass
    parent = os.environ.get("JARVIS_PARENT_PID", "")
    if parent.isdigit():
        pids.add(int(parent))
    return pids


def _find_processes(name: str) -> list[psutil.Process]:
    q = normalize(name).removesuffix(".exe")
    out = []
    for p in psutil.process_iter(["pid", "name"]):
        n = normalize(p.info.get("name") or "").removesuffix(".exe")
        if n == q:
            out.append(p)
    return out


def process_risk(args: dict[str, Any]) -> tuple[Risk, str | None]:
    targets: list[tuple[int, str]] = []
    if args.get("pid"):
        targets.append((args["pid"], _proc_name(args["pid"])))
    if args.get("name"):
        targets += [(p.pid, p.info.get("name") or "?") for p in _find_processes(args["name"])]
        if normalize(args["name"]).startswith("jarvis"):
            return Risk.FORBIDDEN, "no puedo cerrarme a mí mismo"
    protected_names = {n.removesuffix(".exe") for n in PROTECTED_PROCESSES}
    if args.get("name") and normalize(args["name"]).removesuffix(".exe") in protected_names:
        return Risk.FORBIDDEN, f"{args['name']} es un proceso crítico de Windows"
    protected = _protected_pids()
    for pid, name in targets:
        if normalize(name).removesuffix(".exe") in protected_names:
            return Risk.FORBIDDEN, f"{name} es un proceso crítico de Windows"
        if pid in protected:
            return Risk.FORBIDDEN, "es parte de JARVIS"
    return Risk.SENSITIVE, "cierra el proceso sin guardar"


def command_risk(cmd: dict[str, Any] | None) -> tuple[Risk, str | None]:
    if cmd is None:
        return Risk.FORBIDDEN, "comando no autorizado en Configuración"
    joined = " ".join(cmd["argv"])
    if DESTRUCTIVE.search(" " + joined + " "):
        return Risk.SENSITIVE, "el comando puede borrar o cambiar el sistema"
    if not cmd.get("safe"):
        return Risk.SENSITIVE, "comando no marcado como seguro"
    return Risk.ACTION, None


def submit_risk(app_name: str | None, codes_or_text: list[int] | str) -> tuple[Risk, str | None]:
    submits = ("\n" in codes_or_text) if isinstance(codes_or_text, str) else is_submit(codes_or_text)
    if not submits or not app_name:
        return Risk.ACTION, None
    base = normalize(app_name).removesuffix(".exe")
    if any(base == a or base.startswith(a) for a in SUBMIT_SENSITIVE_APPS):
        return Risk.SENSITIVE, f"Enter en {app_name} puede enviar un mensaje o confirmar una operación"
    return Risk.ACTION, None


def run_authorized(cmd: dict[str, Any], timeout_s: int = 60) -> dict[str, Any]:
    kwargs: dict[str, Any] = {"capture_output": True, "timeout": timeout_s, "shell": False}
    if IS_WINDOWS:
        kwargs["creationflags"] = 0x08000000
    started = time.monotonic()
    try:
        proc = subprocess.run(cmd["argv"], **kwargs)  # noqa: S603 — lista fija configurada por el usuario
    except subprocess.TimeoutExpired:
        return {"ok": False, "error": f"Se superó el tiempo límite de {timeout_s} s"}
    except FileNotFoundError:
        return {"ok": False, "error": f"No se encontró el programa {cmd['argv'][0]}"}

    def dec(b: bytes) -> str:
        for enc in ("utf-8", "cp850", "cp1252", "latin-1"):
            try:
                return b.decode(enc)
            except UnicodeDecodeError:
                continue
        return b.decode("utf-8", "replace")

    out, err = dec(proc.stdout), dec(proc.stderr)
    return {
        "ok": proc.returncode == 0, "exit_code": proc.returncode, "seconds": round(time.monotonic() - started, 2),
        "stdout": out[-MAX_OUTPUT:], "stderr": err[-MAX_OUTPUT // 2:],
        "truncated": len(out) > MAX_OUTPUT,
    }


def obj(props: dict[str, Any], required: tuple[str, ...] = ()) -> dict[str, Any]:
    return {"type": "object", "properties": props, "required": list(required), "additionalProperties": False}


def register(registry: ToolRegistry, services: Services, *, catalog: AppCatalog | None = None) -> None:
    settings = services.settings.load
    win = desktop_api()
    catalog = catalog or AppCatalog()

    # ------------------------------------------------------------------ procesos y comandos (todo SO)

    def list_commands(_: dict[str, Any]) -> ToolResult:
        cmds = [{"name": c["name"], "description": c.get("description", ""), "safe": bool(c.get("safe"))}
                for c in settings().commands]
        payload: dict[str, Any] = {"commands": cmds}
        if not cmds:
            payload["note"] = "No hay comandos autorizados. El usuario puede agregarlos en Configuración → Comandos."
        return ToolResult(True, _json(payload), f"{len(cmds)} comandos autorizados")

    def find_cmd(name: str) -> dict[str, Any] | None:
        return next((c for c in settings().commands if c["name"] == name), None)

    def run_command(args: dict[str, Any]) -> ToolResult:
        cmd = find_cmd(args["name"])
        if cmd is None:
            return ToolResult.error(f"El comando {args['name']} no está autorizado")
        res = run_authorized(cmd, args.get("timeout_s", 60))
        if "error" in res:
            return ToolResult.error(res["error"])
        return ToolResult(res["ok"], _json(res), f"{cmd['name']}: código {res['exit_code']} en {res['seconds']} s")

    def kill_process(args: dict[str, Any]) -> ToolResult:
        risk, why = process_risk(args)
        if risk == Risk.FORBIDDEN:  # defensa en profundidad: la política ya lo bloquea
            return ToolResult.error(f"No permitido: {why}")
        procs = [psutil.Process(args["pid"])] if args.get("pid") else _find_processes(args.get("name", ""))
        if not procs:
            return ToolResult.error("No hay ningún proceso con ese nombre o PID")
        killed = []
        for p in procs:
            try:
                name = p.name()
                p.terminate()
                killed.append({"pid": p.pid, "name": name})
            except psutil.Error as exc:
                return ToolResult.error(f"No se pudo cerrar {p.pid}: {exc}")
        gone, alive = psutil.wait_procs(procs, timeout=3)
        for p in alive:
            try:
                p.kill()
            except psutil.Error:
                pass
        return ToolResult(True, _json({"terminated": killed}), f"{len(killed)} procesos cerrados")

    def describe_kill(args: dict[str, Any]) -> str:
        if args.get("pid"):
            return f"Forzar el cierre del proceso {_proc_name(args['pid'])} (PID {args['pid']}); se pierde lo no guardado"
        n = len(_find_processes(args.get("name", "")))
        return f"Forzar el cierre de {args.get('name')} ({n} procesos); se pierde lo no guardado"

    def request_authorization(args: dict[str, Any]) -> ToolResult:
        # Si llegó hasta acá, el usuario la aprobó en el diálogo (riesgo sensible).
        return ToolResult(True, _json({"authorized": True, "action": args["action"]}), "Autorizado por el usuario")

    tools = [
        Tool("list_commands", "computer", "Lista los comandos que el usuario autorizó a ejecutar.",
             obj({}), Risk.READ, list_commands),
        Tool("run_command", "computer",
             "Ejecuta uno de los comandos autorizados por el usuario (por nombre; no admite comandos libres).",
             obj({"name": {"type": "string", "pattern": "^[a-z0-9_]{1,64}$"},
                  "timeout_s": {"type": "integer", "minimum": 1, "maximum": 600}}, ("name",)),
             Risk.ACTION, run_command, assess=lambda a: command_risk(find_cmd(a.get("name", ""))),
             describe=lambda a: (f"Ejecutar «{a.get('name')}»: " + " ".join(c["argv"])) if (c := find_cmd(a.get("name", ""))) else f"Ejecutar {a.get('name')}"),
        Tool("kill_process", "computer",
             "Fuerza el cierre de un proceso por PID o nombre (p. ej. chrome.exe). Pierde lo no guardado: "
             "prefiere close_window cuando sea posible.",
             obj({"pid": {"type": "integer", "minimum": 1}, "name": {"type": "string", "minLength": 2, "maxLength": 100}}),
             Risk.SENSITIVE, kill_process, assess=process_risk, describe=describe_kill),
        Tool("request_authorization", "system",
             "Pide autorización explícita al usuario antes de un paso irreversible que harías con clics o "
             "teclas: enviar un mensaje o correo, publicar, comprar, pagar, aceptar términos o cambiar una "
             "configuración crítica. Describe exactamente qué vas a hacer. Si responde que no, no lo hagas.",
             obj({"action": {"type": "string", "minLength": 5, "maxLength": 500},
                  "details": {"type": "string", "maxLength": 2000}}, ("action",)),
             Risk.SENSITIVE, request_authorization,
             describe=lambda a: a.get("action", "") + (f" — {a['details']}" if a.get("details") else "")),
    ]

    # ------------------------------------------------------------------ escritorio (sólo Windows)

    if win is not None:
        def foreground_app() -> str | None:
            fg = win.foreground_window()
            return _proc_name(fg["pid"]) if fg else None

        def list_apps(args: dict[str, Any]) -> ToolResult:
            apps = catalog.apps()
            if args.get("query"):
                apps = [a for _, a in match_apps(args["query"], apps, limit=20)]
            names = sorted({a["name"] for a in apps}, key=str.lower)
            aliases = settings().apps
            return ToolResult(True, _json({"apps": names[:300], "aliases": aliases, "total": len(names)}),
                              f"{len(names)} aplicaciones")

        def resolve_app(name: str) -> dict[str, str] | None:
            aliases = {normalize(k): v for k, v in settings().apps.items()}
            if normalize(name) in aliases:
                target = aliases[normalize(name)]
                return {"name": name, "id": target, "kind": "alias"}
            matches = match_apps(name, catalog.apps(), limit=3)
            return matches[0][1] if matches and matches[0][0] >= 0.7 else None

        def open_app(args: dict[str, Any]) -> ToolResult:
            app = resolve_app(args["name"])
            if app is None:
                near = [a["name"] for _, a in match_apps(args["name"], catalog.apps(), limit=5)]
                msg = f"No encontré una aplicación llamada «{args['name']}»."
                if near:
                    msg += f" Parecidas: {', '.join(near)}."
                return ToolResult.error(msg)
            if app["kind"] == "alias":
                open_default(app["id"])
            else:
                launch_app(app)
            return ToolResult(True, _json({"opened": app["name"]}), f"Abriendo {app['name']}")

        def list_windows(_: dict[str, Any]) -> ToolResult:
            wins = win.list_windows()
            for w in wins:
                w["app"] = _proc_name(w["pid"])
            return ToolResult(True, _json(wins), f"{len(wins)} ventanas")

        def find_window(args: dict[str, Any]) -> dict | None:
            wins = win.list_windows()
            if args.get("hwnd"):
                return next((w for w in wins if w["hwnd"] == args["hwnd"]), None)
            q = normalize(args.get("title", ""))
            for w in wins:
                w["app"] = _proc_name(w["pid"])
            exact = [w for w in wins if q and (q in normalize(w["title"]) or q == normalize(w["app"]).removesuffix(".exe"))]
            return exact[0] if exact else None

        def window_tool(action: str):
            def handler(args: dict[str, Any]) -> ToolResult:
                w = find_window(args)
                if w is None:
                    return ToolResult.error("No encontré esa ventana. Usa list_windows para ver las abiertas.")
                ok = win.focus_window(w["hwnd"]) if action == "focus" else win.window_action(w["hwnd"], action)
                verbs = {"focus": "Al frente", "minimize": "Minimizada", "maximize": "Maximizada",
                         "restore": "Restaurada", "close": "Cerrando"}
                return ToolResult(bool(ok), _json({"window": w["title"], "action": action}),
                                  f"{verbs[action]}: {w['title'][:60]}")
            return handler

        def type_text(args: dict[str, Any]) -> ToolResult:
            win.type_text(args["text"])
            return ToolResult(True, _json({"typed_chars": len(args["text"]), "window": foreground_app()}),
                              f"Escribí {len(args['text'])} caracteres")

        def press_keys(args: dict[str, Any]) -> ToolResult:
            try:
                combos = [parse_combo(c) for c in args["keys"]]
            except KeyComboError as exc:
                return ToolResult.error(str(exc))
            for codes in combos:
                win.send_combo(codes)
                time.sleep(0.08)
            return ToolResult(True, _json({"pressed": args["keys"]}), " → ".join(args["keys"]))

        def mouse(args: dict[str, Any]) -> ToolResult:
            action = args["action"]
            x, y = args.get("x"), args.get("y")
            if action == "move":
                if x is None or y is None:
                    return ToolResult.error("move necesita x e y")
                win.mouse_move(x, y)
            elif action == "scroll":
                win.mouse_scroll(args.get("amount", -3))
            else:
                win.mouse_click(x, y, args.get("button", "left"), 2 if action == "double_click" else 1)
            return ToolResult(True, _json(args), f"Mouse: {action}" + (f" en ({x}, {y})" if x is not None else ""))

        def get_volume(_: dict[str, Any]) -> ToolResult:
            v = win.get_volume()
            if v is None:
                return ToolResult.error("No se puede leer el volumen (falta el componente pycaw)")
            return ToolResult(True, _json(v), f"Volumen {v['percent']}%" + (" (silenciado)" if v["muted"] else ""))

        def set_volume(args: dict[str, Any]) -> ToolResult:
            if args.get("percent") is None and args.get("mute") is None:
                return ToolResult.error("Indica percent o mute")
            v = win.set_volume(args.get("percent"), args.get("mute"))
            return ToolResult(True, _json(v), "Volumen " + (f"{v['percent']}%" if v.get("percent") is not None else "")
                              + (" silenciado" if v.get("muted") else ""))

        def assess_type(args: dict[str, Any]) -> tuple[Risk, str | None]:
            return submit_risk(foreground_app(), args.get("text", ""))

        def assess_keys(args: dict[str, Any]) -> tuple[Risk, str | None]:
            try:
                codes = [c for k in args.get("keys", []) for c in parse_combo(k)]
            except KeyComboError:
                return Risk.ACTION, None
            return submit_risk(foreground_app(), codes)

        def describe_input(kind: str):
            def describe(args: dict[str, Any]) -> str:
                target = foreground_app() or "la ventana activa"
                if kind == "type":
                    return f"Escribir en {target}: «{args.get('text', '')[:300]}»"
                return f"Pulsar {' → '.join(args.get('keys', []))} en {target}"
            return describe

        win_props = {"title": {"type": "string", "minLength": 1, "maxLength": 200,
                               "description": "Parte del título o nombre de la app (p. ej. 'chrome', 'Excel')"},
                     "hwnd": {"type": "integer"}}
        tools += [
            Tool("list_apps", "computer", "Lista las aplicaciones instaladas (menú Inicio) y los alias del usuario.",
                 obj({"query": {"type": "string", "maxLength": 100}}), Risk.READ, list_apps),
            Tool("open_app", "computer",
                 "Abre una aplicación instalada por su nombre (p. ej. 'Calculadora', 'Google Chrome', 'Word', "
                 "'Spotify') o un alias del usuario.",
                 obj({"name": {"type": "string", "minLength": 1, "maxLength": 100}}, ("name",)),
                 Risk.ACTION, open_app, describe=lambda a: f"Abrir {a.get('name')}"),
            Tool("list_windows", "computer", "Lista las ventanas abiertas (título, aplicación, estado, cuál está al frente).",
                 obj({}), Risk.READ, list_windows),
            Tool("focus_window", "computer", "Trae una ventana al frente.", obj(win_props), Risk.ACTION,
                 window_tool("focus"), describe=lambda a: f"Cambiar a la ventana {a.get('title') or a.get('hwnd')}"),
            Tool("arrange_window", "computer", "Minimiza, maximiza o restaura una ventana.",
                 obj({**win_props, "action": {"type": "string", "enum": ["minimize", "maximize", "restore"]}}, ("action",)),
                 Risk.ACTION, lambda a: window_tool(a["action"])(a),
                 describe=lambda a: f"{a.get('action')} {a.get('title') or a.get('hwnd')}"),
            Tool("close_window", "computer",
                 "Cierra una ventana como si se pulsara la X (la app puede preguntar si guardar).",
                 obj(win_props), Risk.ACTION, window_tool("close"),
                 describe=lambda a: f"Cerrar la ventana {a.get('title') or a.get('hwnd')}"),
            Tool("type_text", "computer",
                 "Escribe texto en la ventana activa (admite tildes y ñ). Asegúrate antes de que la ventana correcta "
                 "esté al frente. No incluyas Enter si eso envía algo: pide autorización.",
                 obj({"text": {"type": "string", "minLength": 1, "maxLength": 5000}}, ("text",)),
                 Risk.ACTION, type_text, assess=assess_type, describe=describe_input("type")),
            Tool("press_keys", "computer",
                 "Pulsa teclas o atajos en orden, p. ej. ['ctrl+s'], ['win+d'], ['alt+tab'], ['enter'].",
                 obj({"keys": {"type": "array", "items": {"type": "string", "maxLength": 40}, "minItems": 1,
                               "maxItems": 20}}, ("keys",)),
                 Risk.ACTION, press_keys, assess=assess_keys, describe=describe_input("keys")),
            Tool("mouse", "computer",
                 "Mueve el mouse, hace clic (izquierdo, derecho, doble) o desplaza la rueda. Coordenadas en píxeles "
                 "de pantalla; obtenlas de una captura de pantalla.",
                 obj({"action": {"type": "string", "enum": ["move", "click", "double_click", "scroll"]},
                      "x": {"type": "integer"}, "y": {"type": "integer"},
                      "button": {"type": "string", "enum": ["left", "right", "middle"]},
                      "amount": {"type": "integer", "minimum": -50, "maximum": 50,
                                 "description": "scroll: positivo arriba, negativo abajo"}}, ("action",)),
                 Risk.ACTION, mouse,
                 describe=lambda a: f"Mouse {a.get('action')}" + (f" en ({a.get('x')}, {a.get('y')})" if a.get("x") is not None else "")),
            Tool("get_volume", "computer", "Devuelve el volumen del sistema y si está silenciado.", obj({}),
                 Risk.READ, get_volume),
            Tool("set_volume", "computer", "Cambia el volumen del sistema (0–100) o lo silencia.",
                 obj({"percent": {"type": "integer", "minimum": 0, "maximum": 100}, "mute": {"type": "boolean"}}),
                 Risk.ACTION, set_volume, describe=lambda a: f"Volumen {a.get('percent', '')}% {'silencio' if a.get('mute') else ''}".strip()),
        ]

    for tool in tools:
        registry.register(tool)


__all__ = ["register", "process_risk", "command_risk", "submit_risk", "run_authorized", "PROTECTED_PROCESSES"]
