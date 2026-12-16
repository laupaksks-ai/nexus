import asyncio
import json

from jarvis_core.tools import build_registry


def test_system_tools_return_real_data():
    reg = build_registry()
    status = asyncio.run(reg.get("get_system_status").run({}))
    data = json.loads(status.content)
    assert status.ok and data["memory"]["total_gb"] > 0 and data["cpu"]["cores_logical"] >= 1

    procs = asyncio.run(reg.get("list_processes").run({"sort_by": "memory", "limit": 3}))
    assert procs.ok and len(json.loads(procs.content)) <= 3

    dt = asyncio.run(reg.get("get_datetime").run({}))
    assert dt.ok and "iso" in json.loads(dt.content)


def test_schema_validation():
    tool = build_registry().get("list_processes")
    assert tool.validate({"limit": 3}) is None
    assert "inválida" in tool.validate({"limit": 500})
    assert tool.validate("no es objeto") is not None
    assert tool.api_definition()["eager_input_streaming"] is True
