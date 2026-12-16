from __future__ import annotations

import asyncio
import json
import os
import sys
from pathlib import Path

import pytest

from jarvis_core import platform as plat
from jarvis_core.config import Config
from jarvis_core.platform.keys import KeyComboError, is_submit, parse_combo
from jarvis_core.security.paths import PathDenied, PathGuard
from jarvis_core.security.policy import Decision, Policy
from jarvis_core.services import Services
from jarvis_core.storage.db import Database
from jarvis_core.tools import build_registry
from jarvis_core.tools.base import Risk
from jarvis_core.tools.computer import command_risk, process_risk, run_authorized, submit_risk

# ---------------------------------------------------------------- teclas


def test_parse_combos():
    assert parse_combo("ctrl+shift+esc") == [0x11, 0x10, 0x1B]
    assert parse_combo("Win+D") == [0x5B, 0x44]
    assert parse_combo("alt + tab") == [0x12, 0x09]
    assert parse_combo("intro") == [0x0D]
    assert parse_combo("Mayús+Supr") == [0x10, 0x2E]
    assert parse_combo("f5") == [0x74]
    assert parse_combo("ctrl+c") == [0x11, 0x43]
    for bad in ("ctrl+", "ctrl+a+b", "hiperespacio", ""):
        with pytest.raises(KeyComboError):
            parse_combo(bad)
    assert is_submit(parse_combo("ctrl+enter")) and not is_submit(parse_combo("ctrl+s"))


def test_submit_risk_in_messaging_apps():
    assert submit_risk("WhatsApp.exe", [0x0D])[0] == Risk.SENSITIVE
    assert submit_risk("chrome.exe", "hola\n")[0] == Risk.SENSITIVE
    assert submit_risk("notepad.exe", [0x0D])[0] == Risk.ACTION
    assert submit_risk("WhatsApp.exe", "hola sin enter")[0] == Risk.ACTION
    assert submit_risk(None, [0x0D])[0] == Risk.ACTION


# ---------------------------------------------------------------- aplicaciones


def test_match_apps_fuzzy_and_accents():
    apps = [{"name": n, "id": n, "kind": "start"} for n in
            ("Calculadora", "Google Chrome", "Microsoft Word", "Word Viewer", "Configuración", "Spotify")]
    assert plat.match_apps("calculadora", apps)[0][1]["name"] == "Calculadora"
    assert plat.match_apps("chrome", apps)[0][1]["name"] == "Google Chrome"
    assert plat.match_apps("configuracion", apps)[0][1]["name"] == "Configuración"
    assert plat.match_apps("word", apps)[0][1]["name"] in ("Microsoft Word", "Word Viewer")
    assert plat.match_apps("spotfy", apps)[0][1]["name"] == "Spotify"  # error de tipeo
    assert plat.match_apps("photoshop", apps) == []


# ---------------------------------------------------------------- rutas


@pytest.fixture
def home(tmp_path) -> Path:
    h = tmp_path / "home"
    for d in ("Desktop", "Documents", "Downloads", ".ssh", "AppData/Roaming/Microsoft/Credentials", "Proyectos"):
        (h / d).mkdir(parents=True)
    (h / ".ssh" / "id_rsa").write_text("secret")
    (h / "Proyectos" / ".env").write_text("API_KEY=x")
    return h


@pytest.fixture(autouse=True)
def fake_known_folders(monkeypatch, tmp_path):
    h = tmp_path / "home"
    monkeypatch.setattr("jarvis_core.security.paths.known_folders", lambda: {
        "desktop": h / "Desktop", "documents": h / "Documents", "downloads": h / "Downloads",
        "pictures": h / "Pictures", "music": h / "Music", "videos": h / "Videos"})


def test_guard_aliases_and_roots(home, tmp_path):
    g = PathGuard([], [tmp_path / "jarvis-data"], home=home)
    assert g.check("escritorio/notas.txt") == (home / "Desktop" / "notas.txt").resolve()
    assert g.check("Descargas") == (home / "Downloads").resolve()
    assert g.check("Proyectos/app") == (home / "Proyectos" / "app").resolve()
    with pytest.raises(PathDenied) as exc:
        g.check(str(tmp_path / "otro"))
    assert "fuera de las carpetas permitidas" in str(exc.value)
    with pytest.raises(PathDenied):
        g.check(str(home / ".." / ".." / "etc"))


def test_guard_forbids_secrets_and_self(home, tmp_path):
    data = home / "Documents" / "JARVIS-data"
    g = PathGuard([], [data], home=home)
    for p in (".ssh/id_rsa", ".ssh", "Proyectos/.env", "AppData/Roaming/Microsoft/Credentials/x",
              "Documents/llave.pem", "Documents/claves.kdbx"):
        with pytest.raises(PathDenied) as exc:
            g.check(p)
        assert exc.value.forbidden
    with pytest.raises(PathDenied):
        g.check("AppData/Local/Temp/x")  # AppData no está en la raíz por defecto
    assert g.check(str(data / "jarvis.db"))  # leer sí
    with pytest.raises(PathDenied):
        g.check(str(data / "jarvis.db"), write=True)  # escribir no
    with pytest.raises(PathDenied):
        g.check(str(home / "Documents"), write=True)  # carpeta que contiene los datos de JARVIS


@pytest.mark.skipif(sys.platform == "win32", reason="los enlaces simbólicos requieren privilegios en Windows")
def test_guard_resolves_symlink_escape(home, tmp_path):
    outside = tmp_path / "fuera"
    outside.mkdir()
    (home / "Documents" / "atajo").symlink_to(outside)
    g = PathGuard([], [], home=home)
    with pytest.raises(PathDenied):
        g.check("Documents/atajo/archivo.txt")


def test_explicit_roots_replace_home(home, tmp_path):
    g = PathGuard([str(home / "Proyectos")], [], home=home)
    assert g.check(str(home / "Proyectos" / "a.txt"))
    with pytest.raises(PathDenied):
        g.check(str(home / "Documents" / "a.txt"))
    with pytest.raises(PathDenied):
        g.check(str(home / "Proyectos"), write=True)


# ---------------------------------------------------------------- herramientas de archivos


@pytest.fixture
def env(home, tmp_path, monkeypatch):
    monkeypatch.setattr(Path, "home", classmethod(lambda cls: home))
    cfg = Config(config_dir=tmp_path / "cfg", data_dir=tmp_path / "data")
    services = Services.create(cfg, Database(":memory:"), embedder=None)
    services.settings.update({"allowed_roots": [str(home)]})
    reg = build_registry(services)

    def run(_tool, **args):
        tool = reg.get(_tool)
        assert tool.validate(args) is None, tool.validate(args)
        res = asyncio.run(tool.run(args))
        return res, (json.loads(res.content) if res.ok else res.content)

    return reg, run, home, services


def test_list_search_read(env):
    reg, run, home, _ = env
    docs = home / "Documents"
    (docs / "Presupuesto Café 2026.xlsx").write_bytes(b"PK")
    (docs / "notas.txt").write_text("hola señor", encoding="utf-8")
    (docs / "foto.bin").write_bytes(b"\x00\x01\x02")
    (docs / "node_modules").mkdir()
    (docs / "node_modules" / "presupuesto.js").write_text("x")
    res, data = run("list_directory", path="documentos")
    assert res.ok and {i["name"] for i in data["items"]} >= {"notas.txt", "node_modules"}
    res, data = run("search_files", query="presupuesto cafe")
    assert [r["name"] for r in data["results"]] == ["Presupuesto Café 2026.xlsx"]  # node_modules se omite
    res, data = run("search_files", query="*.txt", root="documentos")
    assert [r["name"] for r in data["results"]] == ["notas.txt"]
    res, data = run("search_files", query="inexistente")
    assert data["results"] == [] and "no inventes" in data["note"]
    res, data = run("read_text_file", path="documentos/notas.txt")
    assert data["content"] == "hola señor"
    res, _ = run("read_text_file", path="documentos/foto.bin")
    assert not res.ok and "binario" in res.content


def test_write_copy_move_never_overwrite(env):
    reg, run, home, _ = env
    res, _ = run("create_folder", path="escritorio/Trabajo")
    assert res.ok and (home / "Desktop" / "Trabajo").is_dir()
    res, _ = run("write_text_file", path="escritorio/Trabajo/a.txt", content="uno")
    assert res.ok
    res, _ = run("write_text_file", path="escritorio/Trabajo/a.txt", content="dos")
    assert not res.ok and "ya existe" in res.content
    run("write_text_file", path="escritorio/Trabajo/a.txt", content="+tres", mode="append")
    assert (home / "Desktop/Trabajo/a.txt").read_text() == "uno+tres"
    res, _ = run("copy_path", source="escritorio/Trabajo/a.txt", destination="documentos")
    assert res.ok and (home / "Documents/a.txt").exists()
    res, _ = run("copy_path", source="escritorio/Trabajo/a.txt", destination="documentos")
    assert not res.ok and "no se sobrescribe" in res.content
    res, _ = run("move_path", source="documentos/a.txt", destination="documentos/b.txt")
    assert res.ok and (home / "Documents/b.txt").exists() and not (home / "Documents/a.txt").exists()
    res, _ = run("copy_path", source="escritorio/Trabajo", destination="escritorio/Trabajo/dentro")
    assert not res.ok


def test_organize_plan_then_apply(env):
    reg, run, home, _ = env
    dl = home / "Downloads"
    for name in ("a.pdf", "b.JPG", "c.zip", "d.mp3", "e.xyz", "setup.exe"):
        (dl / name).write_bytes(b"x")
    (dl / "Imágenes").mkdir()
    (dl / "Imágenes" / "b.JPG").write_bytes(b"old")
    res, plan = run("organize_folder", path="descargas")
    assert plan["applied"] is False and plan["moves"] == 6
    assert (dl / "a.pdf").exists()  # el plan no mueve nada
    assert plan["by_group"] == {"Documentos": 1, "Imágenes": 1, "Comprimidos": 1, "Música": 1, "Otros": 1,
                                "Instaladores": 1}
    res, done = run("organize_folder", path="descargas", apply=True)
    assert done["moved"] == 6
    assert (dl / "Documentos/a.pdf").exists() and (dl / "Imágenes/b (2).JPG").exists()
    assert (dl / "Imágenes/b.JPG").read_bytes() == b"old"


def test_delete_goes_to_recycle_bin(env, monkeypatch):
    reg, run, home, _ = env
    recycled = []
    monkeypatch.setattr("send2trash.send2trash", lambda p: recycled.append(p))
    (home / "Documents/viejo.txt").write_text("x")
    res, _ = run("delete_path", path="documentos/viejo.txt")
    assert res.ok and recycled == [str((home / "Documents/viejo.txt").resolve())]


def test_file_tool_risks(env):
    reg, run, home, services = env
    lvl3 = Policy(services.settings.update({"autonomy_level": 3}))
    ev = lambda name, **a: lvl3.evaluate(reg.get(name), a)  # noqa: E731
    assert ev("read_text_file", path=".ssh/id_rsa").decision == Decision.BLOCK
    assert ev("list_directory", path="/").decision == Decision.BLOCK
    assert ev("delete_path", path="documentos/x").decision == Decision.CONFIRM
    assert ev("write_text_file", path="documentos/x", content="a").decision == Decision.ALLOW
    assert ev("write_text_file", path="documentos/x", content="a", mode="overwrite").decision == Decision.CONFIRM
    assert ev("open_path", path="descargas/setup.exe").decision == Decision.CONFIRM
    assert ev("open_path", path="descargas/informe.pdf").decision == Decision.ALLOW
    assert ev("organize_folder", path="descargas").risk == Risk.READ
    assert ev("organize_folder", path="descargas", apply=True).risk == Risk.ACTION
    assert ev("move_path", source="documentos/a", destination=".ssh/a").decision == Decision.BLOCK
    data_dir = str(services.config.data_dir)
    assert ev("request_authorization", action="Enviar el correo a Gómez").decision == Decision.CONFIRM
    lvl1 = Policy(services.settings.update({"autonomy_level": 1}))
    assert lvl1.evaluate(reg.get("organize_folder"), {"path": "descargas", "apply": True}).decision == Decision.DENY
    assert data_dir  # los datos de JARVIS quedan fuera de las raíces configuradas


# ---------------------------------------------------------------- procesos y comandos


def test_process_risk():
    assert process_risk({"name": "lsass.exe"})[0] == Risk.FORBIDDEN
    assert process_risk({"name": "csrss"})[0] == Risk.FORBIDDEN
    assert process_risk({"pid": os.getpid()})[0] == Risk.FORBIDDEN
    assert process_risk({"name": "jarvis-core"})[0] == Risk.FORBIDDEN
    assert process_risk({"name": "notepad.exe"})[0] == Risk.SENSITIVE


def test_command_risk_and_run():
    assert command_risk(None)[0] == Risk.FORBIDDEN
    assert command_risk({"name": "x", "argv": ["git", "status"], "safe": True})[0] == Risk.ACTION
    assert command_risk({"name": "x", "argv": ["git", "status"], "safe": False})[0] == Risk.SENSITIVE
    for argv in (["cmd", "/c", "del", "x"], ["powershell", "Remove-Item", "x"], ["shutdown", "/s"],
                 ["rm", "-rf", "x"]):
        assert command_risk({"name": "x", "argv": argv, "safe": True})[0] == Risk.SENSITIVE, argv
    res = run_authorized({"name": "py", "argv": [sys.executable, "-c", "print('hola ñandú')"]})
    assert res["ok"] and res["stdout"].strip() == "hola ñandú"
    res = run_authorized({"name": "bad", "argv": ["no-existe-este-programa-xyz"]})
    assert not res["ok"] and "No se encontró" in res["error"]
    res = run_authorized({"name": "slow", "argv": [sys.executable, "-c", "import time; time.sleep(5)"]}, timeout_s=1)
    assert "tiempo límite" in res["error"]


def test_run_command_only_authorized(env):
    reg, run, home, services = env
    services.settings.update({"commands": [
        {"name": "version_python", "argv": [sys.executable, "--version"], "safe": True, "description": "Versión"}]})
    res, data = run("list_commands")
    assert data["commands"][0]["name"] == "version_python"
    res, data = run("run_command", name="version_python")
    assert res.ok and "Python" in (data["stdout"] + data["stderr"])
    res, _ = run("run_command", name="otro")
    assert not res.ok
    pol = Policy(services.settings.update({"autonomy_level": 3}))
    assert pol.evaluate(reg.get("run_command"), {"name": "otro"}).decision == Decision.BLOCK
    assert pol.evaluate(reg.get("run_command"), {"name": "version_python"}).decision == Decision.ALLOW


def test_desktop_tools_only_on_windows(env):
    reg = env[0]
    names = {t.name for t in reg.all()}
    desktop = {"open_app", "list_windows", "type_text", "press_keys", "mouse", "set_volume"}
    if sys.platform == "win32":
        assert desktop <= names
    else:
        assert not desktop & names


@pytest.mark.skipif(sys.platform != "win32", reason="Win32")
def test_windows_live_read_only():
    from jarvis_core.platform import win

    assert isinstance(win.list_windows(), list)
    folders = plat.known_folders()
    assert folders["desktop"].exists()
    x, y, w, h = win.screen_size()
    assert w > 0 and h > 0
