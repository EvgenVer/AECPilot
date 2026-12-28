"""Task T149 (UR78): the card of an «ask» rule shows the change, not the raw arguments."""

from __future__ import annotations

import types
from typing import Any

from aec_secret_filter import tool_rule_card


def core(seen: list[dict]) -> types.SimpleNamespace:
    module = types.SimpleNamespace()

    def gate(**request: Any) -> dict:
        preview = request.get("preview")
        shown = request["display_target"]
        request["drawn"] = preview(shown) if preview else (shown, None)
        seen.append(request)
        return {"approved": True}

    module._run_approval_gate = gate
    module._ask = lambda name, args, callback, rules: module._run_approval_gate(
        display_target=f"{name} args", description="approvals.tools rule"
    )
    return module


def files(calls: list) -> types.SimpleNamespace:
    def write(path: str, content: str, task_id: str) -> Any:
        calls.append((path, content, task_id))
        return lambda: ("write_file", {"path": path, "diff": "+B30"})

    def patch(*args: Any) -> Any:
        calls.append(args)
        return lambda: ("patch", {"path": "x", "diff": "+B30"})

    return types.SimpleNamespace(_write_file_preview=write, _patch_preview=patch)


def plain(text: str, force: bool = False) -> str:
    return text.replace("s3cret", "***")


def test_a_file_write_is_shown_as_its_change_in_the_session_folder() -> None:
    seen: list[dict] = []
    calls: list = []
    module = core(seen)
    assert tool_rule_card.install(module, files(calls), plain)
    assert tool_rule_card.install(module, files(calls), plain)  # once per process
    args = {"path": "записка.md", "content": "B30"}
    tool_rule_card.note_call("write_file", args, "task-7")
    module._ask("write_file", dict(args), None, "write_file")
    assert calls == [("записка.md", "B30", "task-7")]
    assert seen[0]["drawn"][1] == {"path": "записка.md", "diff": "+B30"}
    assert "approvals.tools" not in seen[0]["description"]


def test_a_v4a_patch_names_its_files() -> None:
    calls: list = []
    module = core([])
    tool_rule_card.install(module, files(calls), plain)
    text = (
        "*** Begin Patch\n*** Update File: a.md\n@@\n-1\n+2\n*** Add File: b.md\n+3\n*** End Patch"
    )
    module._ask("patch", {"patch": text}, None, "patch")
    assert calls[0][3:5] == (text, ["a.md", "b.md"])


def test_a_command_is_shown_as_the_command_without_secrets() -> None:
    seen: list[dict] = []
    module = core(seen)
    tool_rule_card.install(module, files([]), plain)
    module._ask("terminal", {"command": "login s3cret"}, None, "terminal")
    module._ask("web_search", {"query": "СП 63"}, None, "web_search")
    assert seen[0]["drawn"] == ("login ***", None)
    assert seen[1]["drawn"] == ("web_search args", None)


def test_a_broken_preview_still_asks() -> None:
    seen: list[dict] = []
    module = core(seen)
    broken = types.SimpleNamespace(_write_file_preview=lambda *_: lambda: 1 / 0)
    tool_rule_card.install(module, broken, plain)
    module._ask("write_file", {"path": "a", "content": "b"}, None, "write_file")
    assert seen[0]["drawn"] == ("write_file args", None)


def test_a_changed_core_keeps_its_own_card() -> None:
    assert not tool_rule_card.install(types.SimpleNamespace(), files([]), plain)
