"""Task T99: the core's own MCP client reaches `aec-workbench` — no model, no network.

Run by `apps/desktop/src/main/workbench/core-probe.test.ts` with HERMES_HOME = a temporary
copy of `runtime/e2e-profile` whose config.yaml carries the entry
`runtime/register-aec-workbench.mjs` writes (url and header as `${VAR}` references), and
with AEC_TASKS_PORT / AEC_TASKS_TOKEN of a server the test started.

Checks (exit code 0 when all pass): the core renders the references and connects, sees the
task tools, and a call creates a task. Prints a JSON report.

`--multiplex` (review T99): the same under the profile multiplexer, as on a machine with
several profiles. There the core renders `${VAR}` only from the profile's secrets, never
from the process environment; the app's secret source (plugin `aec-secret-filter`) fills
them from the names in AEC_PROVIDER_KEY_NAMES. The check proves that path end to end.
"""

from __future__ import annotations

import json
import sys


def multiplex_scope(checks: dict) -> object:
    """Turns the multiplexer on and binds the launch profile's secret scope, as the core
    does for a turn; returns the reset token."""
    import os
    from pathlib import Path

    from agent.secret_scope import build_profile_secret_scope, is_multiplex_active, set_secret_scope
    from hermes_cli.env_loader import hydrate_profile_secret_sources
    from hermes_cli.plugins import discover_plugins
    from tui_gateway.launch_profile_policy import activate_multi_profile_hosting

    discover_plugins()
    # One profile here, so the eager check would not switch it on; force it.
    activate_multi_profile_hosting()
    checks["multiplex_active"] = is_multiplex_active()
    home = Path(os.environ["HERMES_HOME"])
    hydrate_profile_secret_sources(home)
    scope = build_profile_secret_scope(home)
    checks["port_in_profile_secrets"] = scope.get("AEC_TASKS_PORT") == os.environ["AEC_TASKS_PORT"]
    return set_secret_scope(scope, profile_home=str(home))


def main() -> int:
    from tools.mcp_tool_discovery import discover_mcp_tools
    from tools.registry import registry

    result: dict = {"checks": {}, "multiplex": "--multiplex" in sys.argv}
    checks = result["checks"]
    if result["multiplex"]:
        multiplex_scope(checks)
    names = sorted(n for n in discover_mcp_tools() if "workbench" in n)
    result["tools"] = names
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
