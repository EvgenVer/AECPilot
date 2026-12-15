"""Задача 3H.20 (D-190): факты памяти — командой внутри ядра, без его остановки."""

from __future__ import annotations

import json

import pytest
from aec_secret_filter import memory_facts


class FakeMemory:
    def __init__(self) -> None:
        self.filters: dict | None = None

    def get_all(self, *, filters: dict, top_k: int = 20) -> dict:
        self.filters = filters
        self.top_k = top_k
        return {
            "results": [
                {
                    "id": "f1",
                    "memory": "Заказчик — ГБУ",
                    "created_at": "2026-10-07",
                    "metadata": {"channel": "tui"},
                }
            ]
        }


class FakeProvider:
    def __init__(self, tool_answer: str = '{"result": "Memory deleted."}') -> None:
        self._backend = type("B", (), {"_memory": FakeMemory()})()
        self._user_id = "proj-x"
        self.calls: list[tuple[str, dict]] = []
        self.tool_answer = tool_answer
        self.closed = False

    def handle_tool_call(self, name: str, args: dict) -> str:
        self.calls.append((name, args))
        return self.tool_answer

    def shutdown(self) -> None:
        self.closed = True


def test_список_фактов_проекта_по_его_user_id() -> None:
    provider = FakeProvider()
    answer = memory_facts.run("list", "", provider)

    assert answer["ok"] is True
    assert answer["user_id"] == "proj-x"
    assert answer["facts"] == [
        {"id": "f1", "text": "Заказчик — ГБУ", "created_at": "2026-10-07", "channel": "tui"}
    ]
    assert provider._backend._memory.filters == {"user_id": "proj-x"}


def test_удаление_их_инструментом_и_чистка_журнала(monkeypatch: pytest.MonkeyPatch) -> None:
    from aec_secret_filter import mem0_turns

    forgotten: list[str] = []
    monkeypatch.setattr(mem0_turns, "forget_scope_turns", lambda _m, user: forgotten.append(user))
    provider = FakeProvider()

    assert memory_facts.run("delete", "f1", provider) == {"ok": True, "deleted": "f1"}
    assert provider.calls == [("mem0_delete", {"memory_id": "f1"})]
    assert forgotten == ["proj-x"]


def test_отказ_удаления_их_словами() -> None:
    provider = FakeProvider('{"error": "Memory not found: f9"}')
    answer = memory_facts.run("delete", "f9", provider)
    assert answer == {"ok": False, "deleted": "f9", "error": "Memory not found: f9"}


def test_без_backend_причина_их_словами() -> None:
    provider = FakeProvider('{"error": "Storage folder q is already accessed"}')
    provider._backend = None
    with pytest.raises(RuntimeError, match="already accessed"):
        memory_facts.run("list", "", provider)


def test_команда_отвечает_одной_строкой_json_и_отпускает_клиента(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    provider = FakeProvider()
    monkeypatch.setattr(memory_facts, "open_provider", lambda *_: provider)

    answer = json.loads(memory_facts.handle("list"))

    assert answer["ok"] is True
    assert [fact["id"] for fact in answer["facts"]] == ["f1"]
    assert provider.closed is True


def test_команда_не_бросает_и_вычищает_секрет(monkeypatch: pytest.MonkeyPatch) -> None:
    secret = "sk-proj-" + "a1B2c3D4e5F6g7H8i9J0k1L2m3N4o5P6"

    def broken(*_: object) -> None:
        raise ValueError(f"bad key {secret}")

    monkeypatch.setattr(memory_facts, "open_provider", broken)
    answer = json.loads(memory_facts.handle("list"))

    assert answer["ok"] is False
    assert secret not in answer["error"]


def _fake_core(monkeypatch: pytest.MonkeyPatch, *, bound: object | None) -> list[str]:
    """Подставные `agent.secret_scope` и `tui_gateway.launch_profile_policy` ядра:
    журнал входа и выхода из их привязки главного профиля."""
    import contextlib
    import sys
    import types

    events: list[str] = []

    @contextlib.contextmanager
    def launch_scope():
        events.append("enter")
        yield
        events.append("exit")

    scope = types.ModuleType("agent.secret_scope")
    scope.current_secret_scope = lambda: bound
    policy = types.ModuleType("tui_gateway.launch_profile_policy")
    policy.launch_profile_scope_if_multiplexed = launch_scope
    for name, module in (
        ("agent", types.ModuleType("agent")),
        ("agent.secret_scope", scope),
        ("tui_gateway", types.ModuleType("tui_gateway")),
        ("tui_gateway.launch_profile_policy", policy),
    ):
        monkeypatch.setitem(sys.modules, name, module)
    return events


# D-195 (задача 3I.3): при специалистах ядро в мультиплексе, и чтение настройки
# Mem0 вне привязки профиля бросает `UnscopedSecretError` — `command.dispatch`
# привязки не ставит. Команда ставит её сама, их швом.
def test_команда_работает_внутри_привязки_главного_профиля(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    events = _fake_core(monkeypatch, bound=None)
    provider = FakeProvider()

    def opened(*_: object) -> FakeProvider:
        events.append("open")
        return provider

    monkeypatch.setattr(memory_facts, "open_provider", opened)
    answer = json.loads(memory_facts.handle("list"))

    assert answer["ok"] is True
    assert events == ["enter", "open", "exit"]
    assert provider.closed is True


def test_уже_привязанный_вызов_не_перепривязывается(monkeypatch: pytest.MonkeyPatch) -> None:
    events = _fake_core(monkeypatch, bound={"KEY": "v"})
    monkeypatch.setattr(memory_facts, "open_provider", lambda *_: FakeProvider())

    assert json.loads(memory_facts.handle("list"))["ok"] is True
    assert events == []


def test_команда_регистрируется_в_ядре(monkeypatch: pytest.MonkeyPatch) -> None:
    import aec_secret_filter

    monkeypatch.setattr(aec_secret_filter, "install_sync_guard", lambda: True)
    commands: dict[str, object] = {}

    class Ctx:
        def register_hook(self, name: str, fn) -> None:  # noqa: ANN001
            pass

        def register_command(self, name: str, handler, **_kw) -> None:  # noqa: ANN001
            commands[name] = handler

    aec_secret_filter.register(Ctx())
    assert commands["aec-memory-facts"] is memory_facts.handle


# Задача T127: умолчание Mem0 — 20 фактов, и страница «Память» молча обрывалась на них.
def test_list_asks_for_every_fact_not_the_first_twenty() -> None:
    provider = FakeProvider()
    memory_facts.run("list", "", provider)
    assert provider._backend._memory.top_k >= 1000


def test_list_tells_how_many_facts_are_still_being_re_embedded(monkeypatch) -> None:
    from aec_secret_filter import mem0_move

    provider = FakeProvider()
    provider._backend._local_path = "/q"
    state = {"done": 3, "total": 10, "running": True, "error": None}
    monkeypatch.setitem(mem0_move._STATE, "/q", state)
    assert memory_facts.run("list", "", provider)["moving"] == {
        "done": 3,
        "total": 10,
        "failed": False,
    }
    state["done"] = 10
    assert "moving" not in memory_facts.run("list", "", provider)
