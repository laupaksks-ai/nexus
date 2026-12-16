from __future__ import annotations

import asyncio
import json
import shutil
import subprocess
from datetime import datetime
from pathlib import Path

import pytest

from jarvis_core.config import Config
from jarvis_core.security.policy import Decision, Policy
from jarvis_core.services import Services
from jarvis_core.storage.db import Database
from jarvis_core.tools import build_registry
from jarvis_core.tools.base import Risk
from jarvis_core.tools.research import render_report, slug


@pytest.fixture
def env(tmp_path, monkeypatch):
    home = tmp_path / "home"
    (home / "Documents").mkdir(parents=True)
    monkeypatch.setattr(Path, "home", classmethod(lambda cls: home))
    # En Windows las carpetas conocidas salen del sistema (no de Path.home()): se fijan a la casa de prueba.
    monkeypatch.setattr("jarvis_core.platform.desktop_api", lambda: None)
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


@pytest.fixture
def project(env):
    _, _, home, _ = env
    root = home / "proyectos" / "taller"
    (root / "src").mkdir(parents=True)
    (root / "node_modules" / "lib").mkdir(parents=True)
    (root / "src" / "app.py").write_text("import os\n\ndef total(items):\n    return sum(items)  # TODO: IVA\n",
                                         encoding="utf-8")
    (root / "src" / "ui.tsx").write_text("export const Total = () => <b>total</b>;\n", encoding="utf-8")
    (root / "node_modules" / "lib" / "index.js").write_text("// TODO: ignorar\n", encoding="utf-8")
    (root / ".env").write_text("API_KEY=sk-ant-secreto TODO\n", encoding="utf-8")
    (root / "package.json").write_text(json.dumps({"name": "taller", "scripts": {"dev": "vite"},
                                                   "dependencies": {"react": "^19"}}), encoding="utf-8")
    (root / "pyproject.toml").write_text('[project]\nname = "taller-core"\ndependencies = ["fastapi"]\n',
                                         encoding="utf-8")
    (root / "README.md").write_text("# Taller\nGestión de reparaciones.\n", encoding="utf-8")
    return root


def test_project_overview(env, project):
    _, run, _, _ = env
    res, data = run("project_overview", path=str(project))
    assert res.ok
    assert data["languages"] == {"Python": 1, "TypeScript": 1}  # node_modules no cuenta
    files = {m["file"]: m for m in data["manifests"]}
    assert files["package.json"]["scripts"] == {"dev": "vite"} and files["package.json"]["dependencies"] == ["react"]
    assert files["pyproject.toml"]["name"] == "taller-core"
    assert data["readme"].startswith("# Taller")
    assert "node_modules/ (omitida)" in data["tree"] and ".env" not in data["tree"]


def test_search_code_skips_dependencies_and_secrets(env, project):
    _, run, _, _ = env
    res, data = run("search_code", path=str(project), query="todo")
    assert res.ok and data["complete"]
    assert [(m["path"].replace("\\", "/"), m["line"]) for m in data["matches"]] == [("src/app.py", 4)]
    _, data = run("search_code", path=str(project), query=r"def \w+\(", regex=True, glob="*.py")
    assert data["matches"][0]["text"] == "def total(items):"
    res, msg = run("search_code", path=str(project), query="(", regex=True)
    assert not res.ok and "inválida" in msg


def test_read_code_lines(env, project):
    _, run, _, _ = env
    res, data = run("read_code_lines", path=str(project / "src" / "app.py"), start=3, end=10)
    assert res.ok and data["total_lines"] == 4 and data["end"] == 4
    assert data["content"].splitlines()[0] == "3  def total(items):"
    res, _ = run("read_code_lines", path=str(project / ".env"))
    assert not res.ok


def test_developer_tools_are_read_only_and_guarded(env, project, tmp_path):
    reg, _, _, services = env
    pol = Policy(services.settings.load())
    for name in ("project_overview", "search_code", "read_code_lines", "git_status"):
        tool = reg.get(name)
        assert tool.agent == "developer" and tool.risk == Risk.READ
        assert pol.evaluate(tool, {"path": str(tmp_path / "cfg"), "query": "x"}).decision == Decision.BLOCK
    assert pol.evaluate(reg.get("read_code_lines"), {"path": str(project / ".env")}).decision == Decision.BLOCK


@pytest.mark.skipif(shutil.which("git") is None, reason="git no instalado")
def test_git_status_and_hooks_disabled(env, project):
    _, run, _, _ = env
    res, msg = run("git_status", path=str(project))
    assert not res.ok and "repositorio" in msg

    def g(*args):
        subprocess.run(["git", "-C", str(project), *args], check=True, capture_output=True)

    g("init", "-q", "-b", "main")
    g("-c", "user.name=Ana", "-c", "user.email=a@example.com", "add", "src", "README.md")
    g("-c", "user.name=Ana", "-c", "user.email=a@example.com", "commit", "-q", "-m", "Primer commit")
    # Un repositorio malicioso no puede ejecutar comandos vía fsmonitor al consultar el estado.
    marker = project / "pwned"
    g("config", "core.fsmonitor", f"touch {marker}")
    (project / "src" / "app.py").write_text("cambio\n", encoding="utf-8")
    res, data = run("git_status", path=str(project / "src"))
    assert res.ok, data
    assert data["branch"].startswith("main")
    assert data["recent_commits"][0]["subject"] == "Primer commit" and data["recent_commits"][0]["author"] == "Ana"
    assert {"status": "M", "path": "src/app.py"} in data["changes"]
    assert not marker.exists()


def test_save_report(env):
    reg, run, home, services = env
    args = {"title": "Dólar oficial: ¿cómo cerró?", "content": "Cerró estable según el BCRA.",
            "sources": [{"url": "https://www.bcra.gob.ar/", "title": "BCRA [oficial]"}]}
    res, data = run("save_report", **args)
    assert res.ok
    path = Path(data["path"])
    assert path.parent == home / "Documents" / "JARVIS" / "Informes"
    assert path.name.endswith("-dolar-oficial-como-cerro.md")
    text = path.read_text(encoding="utf-8")
    assert "## Fuentes" in text and "1. [BCRA (oficial)](https://www.bcra.gob.ar/)" in text
    _, again = run("save_report", **args)  # nunca sobrescribe
    assert again["path"].endswith("-2.md") and path.read_text(encoding="utf-8") == text

    res, msg = run("save_report", **{**args, "sources": [{"url": "javascript:alert(1)"}]})
    assert not res.ok and "inválidas" in msg
    assert reg.get("save_report").validate({**args, "sources": []}) is not None  # sin fuentes no hay informe

    assert Policy(services.settings.load()).evaluate(reg.get("save_report"), args).decision == Decision.DENY  # nivel 1
    services.settings.update({"autonomy_level": 2})
    pol = Policy(services.settings.load())
    assert pol.evaluate(reg.get("save_report"), args).decision == Decision.CONFIRM
    blocked = pol.evaluate(reg.get("save_report"), {**args, "folder": str(home.parent / "cfg")})
    assert blocked.decision == Decision.BLOCK


def test_report_helpers():
    assert slug("¡Informe 2026: Ñandú & co!") == "informe-2026-nandu-co"
    assert slug("???") == "informe"
    text = render_report("T", "Cuerpo", [{"url": "https://a.com/x"}], datetime(2026, 1, 2, 3, 4))
    assert "02/01/2026 03:04" in text and "1. [a.com](https://a.com/x)" in text


def test_prompt_includes_rules_only_for_enabled_agents(env):
    from jarvis_core.brain.prompts import build_system_prompt

    _, _, _, services = env
    s = services.settings.load()
    assert "save_report" in build_system_prompt(s, {"research", "developer"})
    s.agents_enabled["research"] = False
    prompt = build_system_prompt(s, {"research", "developer"})
    assert "save_report" not in prompt and "project_overview" in prompt
