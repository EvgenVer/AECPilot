"""Task T128 (UR72): a personality is a manner of speech, and the joke presets are gone."""

from __future__ import annotations

import types

from aec_secret_filter import personalities


def core() -> types.SimpleNamespace:
    return types.SimpleNamespace(
        BUILTIN_PERSONALITIES={"concise": "Be brief.", "pirate": "Arrr!"},
        render_personality_prompt=lambda value: str(value or "").strip(),
    )


def test_joke_presets_leave_the_list_and_the_rest_stay() -> None:
    module = core()
    assert personalities.install(module)
    assert module.BUILTIN_PERSONALITIES == {"concise": "Be brief."}


def test_the_role_stays_in_force_under_any_personality_said_once() -> None:
    module = core()
    personalities.install(module)
    personalities.install(module)  # the plugin is registered once per profile
    text = module.render_personality_prompt("Be brief.")
    assert text == f"{personalities.MANNER_ONLY}\n\nBe brief."
    assert module.render_personality_prompt("") == ""  # no personality — nothing added


def test_another_shape_of_the_core_is_reported_not_raised(caplog) -> None:
    assert not personalities.install(types.SimpleNamespace())
    assert "личности" in caplog.text
