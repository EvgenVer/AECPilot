"""Task T151 (UR80): the report export runs on the documents libraries of the payload."""

from __future__ import annotations

import json
import types
from pathlib import Path

from aec_secret_filter import documents_env


def shipped(root: Path) -> Path:
    """A plugin folder whose marker names a runtime with a payload."""
    (root / "runtime" / "bin").mkdir(parents=True)
    (root / "runtime" / "bin" / documents_env.SCRIPT).write_text("", encoding="utf-8")
    (root / "runtime" / "core" / "docs-env" / "site").mkdir(parents=True)
    python = root / "runtime" / "core" / "tools" / "python-3" / "python.exe"
    python.parent.mkdir(parents=True)
    python.write_text("", encoding="utf-8")
    plugin = root / "plugin"
    plugin.mkdir()
    marker = json.dumps({"bin": str(root / "runtime" / "bin")})
    (plugin / documents_env.RUNTIME_FILE).write_text(marker, encoding="utf-8")
    return plugin


def core(calls: list) -> types.SimpleNamespace:
    module = types.SimpleNamespace(
        _helper_script=lambda: Path("skill/report_export.py"),
        _documents_python=lambda: None,
    )

    def run(python: Path, args: list[str]) -> dict:
        calls.append([str(python), str(module._helper_script()), *args])
        return {}

    module._run_helper = run
    return module


def test_their_script_runs_on_the_shipped_interpreter(tmp_path: Path) -> None:
    calls: list = []
    module = core(calls)
    plugin = shipped(tmp_path)
    assert documents_env.install(module, plugin)
    assert documents_env.install(module, plugin)  # the plugin is registered once per profile
    module._run_helper(module._documents_python(), ["--preflight"])
    runtime = tmp_path / "runtime"
    assert calls == [
        [
            str(runtime / "core" / "tools" / "python-3" / "python.exe"),
            str(runtime / "bin" / documents_env.SCRIPT),
            str(Path("skill/report_export.py")),
            "--preflight",
        ]
    ]


def test_without_a_payload_the_core_keeps_its_own_answer(tmp_path: Path) -> None:
    module = core([])
    assert not documents_env.install(module, tmp_path)
    assert module._documents_python() is None


def test_another_shape_of_the_core_is_reported_not_raised(tmp_path: Path, caplog) -> None:
    assert not documents_env.install(types.SimpleNamespace(), shipped(tmp_path))
    assert "экспорт" in caplog.text
