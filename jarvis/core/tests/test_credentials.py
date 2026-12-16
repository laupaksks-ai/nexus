import keyring.backends.fail
import pytest

from jarvis_core.credentials import CredentialStore, CredentialStoreError


def test_secure_store_roundtrip(keyring_backend, monkeypatch):
    monkeypatch.delenv("ANTHROPIC_API_KEY", raising=False)
    store = CredentialStore(keyring_backend)
    assert store.status().configured is False
    store.set_anthropic_key("sk-ant-test")
    assert store.get_anthropic_key() == "sk-ant-test"
    assert store.status().as_dict()["source"] == "secure_store"
    assert store.delete_anthropic_key() and store.get_anthropic_key() is None


def test_refuses_insecure_backend(monkeypatch):
    monkeypatch.delenv("ANTHROPIC_API_KEY", raising=False)
    store = CredentialStore(keyring.backends.fail.Keyring())
    assert store.secure_backend_name() is None
    with pytest.raises(CredentialStoreError):
        store.set_anthropic_key("sk-ant-test")


def test_env_fallback(keyring_backend, monkeypatch):
    monkeypatch.setenv("ANTHROPIC_API_KEY", "sk-env")
    store = CredentialStore(keyring_backend)
    assert store.get_anthropic_key() == "sk-env"
    assert store.status().source == "environment"


def test_rejects_bad_key(keyring_backend):
    with pytest.raises(ValueError):
        CredentialStore(keyring_backend).set_anthropic_key("con espacios")
