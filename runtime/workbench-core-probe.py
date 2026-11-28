"""Task T99: the core's own MCP client reaches `aec-workbench` — no model, no network.

Run by `apps/desktop/src/main/workbench/core-probe.test.ts` with HERMES_HOME = a temporary
copy of `runtime/e2e-profile` whose config.yaml carries the entry
`runtime/register-aec-workbench.mjs` writes (url and header as `${VAR}` references), and
with AEC_TASKS_PORT / AEC_TASKS_TOKEN of a server the test started.

Checks (exit code 0 when all pass): the core renders the references and connects, sees the
task tools, and a call creates a task. Prints a JSON report.
"""

from __future__ import annotations

import json
import sys


def main() -> int:
    from tools.mcp_tool_discovery import discover_mcp_tools
    from tools.registry import registry

    names = sorted(n for n in discover_mcp_tools() if "workbench" in n)
    result: dict = {"tools": names, "checks": {}}
    checks = result["checks"]
    checks["sees_task_tools"] = any(n.endswith("task_create") for n in names) and len(names) >= 10

    created = ""
    create = next((n for n in names if n.endswith("task_create")), None)
    if create:
        get = getattr(registry, "get_entry", None)
        entry = get(create) if get else registry._tools[create]
        created = str(entry.handler({"title": "Проба ядра", "due": "2026-12-01"}))
    checks["call_creates_task"] = "Проба ядра" in created
    # Task T106: the canvas tools are on the same server and answer.
    checks["sees_canvas_tools"] = all(
        any(n.endswith(tool) for n in names)
        for tool in ("canvases_list", "canvas_read", "canvas_draw", "canvas_annotate")
    )
    listed = ""
    canvases = next((n for n in names if n.endswith("canvases_list")), None)
    if canvases:
        get = getattr(registry, "get_entry", None)
        entry = get(canvases) if get else registry._tools[canvases]
        listed = str(entry.handler({}))
    checks["canvas_call_answers"] = "[]" in listed
    result["canvases"] = listed[:300]
    result["created"] = created[:300]
    result["ok"] = all(checks.values())
    print(json.dumps(result, ensure_ascii=False, indent=2))
    return 0 if result["ok"] else 1


if __name__ == "__main__":
    sys.exit(main())
