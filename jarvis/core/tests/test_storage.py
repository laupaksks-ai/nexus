import pytest

from jarvis_core.storage.db import MIGRATIONS, Database
from jarvis_core.storage.repos import AuditRepo, ConversationRepo, SettingsRepo, UsageRepo


@pytest.fixture
def db():
    return Database(":memory:")


def test_migrations_applied(db):
    assert db.migrate() == len(MIGRATIONS)


def test_conversation_roundtrip(db):
    repo = ConversationRepo(db)
    cid = repo.create("  Buenos   días, JARVIS  ")
    assert repo.get(cid)["title"] == "Buenos días, JARVIS"
    repo.add_message(cid, "user", [{"type": "text", "text": "hola"}], "hola")
    repo.add_message(cid, "assistant", [{"type": "tool_use", "id": "1", "name": "x", "input": {}}], None)
    assert [m["role"] for m in repo.history(cid)] == ["user", "assistant"]
    assert [m["display_text"] for m in repo.visible_messages(cid)] == ["hola"]
    assert repo.list()[0]["message_count"] == 1
    assert repo.delete(cid) and repo.history(cid) == []


def test_settings_validation_and_persistence(db):
    repo = SettingsRepo(db)
    assert repo.load().autonomy_level == 1
    assert repo.update({"autonomy_level": 2, "agents_enabled": {"system": False}}).autonomy_level == 2
    assert repo.load().agents_enabled["system"] is False and repo.load().agents_enabled["memory"] is True
    for bad in ({"autonomy_level": 7}, {"effort": "turbo"}, {"model": "gpt-4"}, {"nope": 1},
                {"blocklist": ["rm -rf"]}):
        with pytest.raises((ValueError, TypeError)):
            repo.update(bad)
    assert repo.load().autonomy_level == 2


def test_audit_and_usage(db):
    audit = AuditRepo(db)
    eid = audit.record("tool_call", tool="t", input={"a": 1}, decision="confirm")
    audit.complete(eid, decision="confirmed", ok=True, result_summary="hecho")
    entry = audit.recent()[0]
    assert entry["decision"] == "confirmed" and entry["ok"] is True and entry["input"] == {"a": 1}

    usage = UsageRepo(db)
    usage.record(None, "claude-opus-5-5", {"input_tokens": 100, "output_tokens": 20})
    usage.record(None, "claude-opus-5-5", {"input_tokens": 50, "output_tokens": 5})
    s = usage.summary()
    assert s["total"]["input_tokens"] == 150 and s["total"]["requests"] == 2
    assert s["by_model"][0]["model"] == "claude-opus-5-5"
