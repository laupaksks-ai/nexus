import pytest

from jarvis_core.config import ConfigError, load_config


def test_defaults(tmp_path, monkeypatch):
    monkeypatch.setenv("JARVIS_HOME", str(tmp_path))
    monkeypatch.delenv("JARVIS_PORT", raising=False)
    cfg = load_config(tmp_path / "missing.toml")
    assert cfg.host == "127.0.0.1" and cfg.port == 8765 and cfg.db_path == tmp_path / "jarvis.db"


def test_rejects_network_exposure(tmp_path):
    p = tmp_path / "j.toml"
    p.write_text('[core]\nhost = "0.0.0.0"\n')
    with pytest.raises(ConfigError):
        load_config(p)


def test_example_config_parses(monkeypatch):
    from pathlib import Path

    monkeypatch.delenv("JARVIS_PORT", raising=False)
    example = Path(__file__).parents[2] / "config" / "jarvis.example.toml"
    cfg = load_config(example)
    assert cfg.port == 8765
