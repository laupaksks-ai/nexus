from jarvis_core.security.policy import Decision, Policy
from jarvis_core.storage.repos import RuntimeSettings
from jarvis_core.tools.base import Risk, Tool, ToolResult


def make_tool(name="t", risk=Risk.ACTION, agent="system", assess=None):
    return Tool(name=name, agent=agent, description="d",
                input_schema={"type": "object", "properties": {"cmd": {"type": "string"}}},
                risk=risk, handler=lambda a: ToolResult(True, "ok", "ok"), assess=assess)


def settings(level, **kw):
    return RuntimeSettings(autonomy_level=level, agents_enabled={"system": True, "computer": True}, **kw)


def test_level1_reads_only():
    p = Policy(settings(1))
    assert p.evaluate(make_tool(risk=Risk.READ), {}).decision == Decision.ALLOW
    assert p.evaluate(make_tool(risk=Risk.ACTION), {}).decision == Decision.DENY
    assert p.evaluate(make_tool(risk=Risk.SENSITIVE), {}).decision == Decision.DENY
    assert not p.offered(make_tool(risk=Risk.ACTION))
    assert p.offered(make_tool(risk=Risk.READ))


def test_level2_actions_confirm_unless_allowlisted():
    p = Policy(settings(2, allowlist=["open_app"]))
    assert p.evaluate(make_tool("x"), {}).decision == Decision.CONFIRM
    assert p.evaluate(make_tool("open_app"), {}).decision == Decision.ALLOW


def test_sensitive_always_confirms_even_allowlisted_and_level3():
    for level in (2, 3):
        p = Policy(settings(level, allowlist=["delete_file"]))
        assert p.evaluate(make_tool("delete_file", Risk.SENSITIVE), {}).decision == Decision.CONFIRM


def test_level3_actions_allowed():
    assert Policy(settings(3)).evaluate(make_tool(), {}).decision == Decision.ALLOW


def test_forbidden_and_blocklist_block():
    p = Policy(settings(3, blocklist=["t"]))
    assert p.evaluate(make_tool("t", Risk.READ), {}).decision == Decision.BLOCK
    assert not p.offered(make_tool("t", Risk.READ))
    assert Policy(settings(3)).evaluate(make_tool(risk=Risk.FORBIDDEN), {}).decision == Decision.BLOCK


def test_dynamic_escalation_never_lowers():
    def assess(args):
        return (Risk.FORBIDDEN, "formatear disco") if "format" in args.get("cmd", "") else (Risk.READ, None)

    tool = make_tool(risk=Risk.ACTION, assess=assess)
    p = Policy(settings(3))
    assert p.evaluate(tool, {"cmd": "dir"}).decision == Decision.ALLOW  # READ no baja de ACTION
    assert p.evaluate(tool, {"cmd": "dir"}).risk == Risk.ACTION
    r = p.evaluate(tool, {"cmd": "format c:"})
    assert r.decision == Decision.BLOCK and "formatear" in r.reason


def test_disabled_agent_denied():
    p = Policy(RuntimeSettings(autonomy_level=3, agents_enabled={"system": False}))
    assert p.evaluate(make_tool(risk=Risk.READ), {}).decision == Decision.DENY
    assert not p.offered(make_tool(risk=Risk.READ))
