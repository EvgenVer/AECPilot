"""Карточка правила «спрашивать» показывает, что произойдёт (задача T149, UR78).

Правило `approvals.tools: ask` ядро 1.1.2 применяет к любому инструменту, но в карточку
кладёт строку вида `write_file {"content": …, "path": …}` и английское пояснение. Для
защищённых файлов оно само рисует изменения построчно — теми же функциями здесь
дополняется запрос по правилу: правка файла показана изменениями, команда — командой.

Правка — обёртка одного имени в модуле ядра, в памяти процесса; что решает правило и
кто отвечает, она не меняет. Любой сбой показа оставляет карточку ядра.
"""

from __future__ import annotations

import contextvars
import json
import logging
import threading
from collections import OrderedDict
from collections.abc import Callable
from typing import Any

logger = logging.getLogger(__name__)

_FLAG = "_aec_tool_rule_card"
_ASKED: contextvars.ContextVar[tuple[str, Any] | None] = contextvars.ContextVar(
    "aec_tool_rule_asked", default=None
)

#: Правило ядро читает без номера задачи, а относительный путь без него не разрешить. Номер
#: знает хук `pre_tool_call` — он идёт прямо перед правилом, но, возможно, в другом потоке.
_KEEP = 64
_tasks: OrderedDict[str, str] = OrderedDict()
_lock = threading.Lock()

_DESCRIPTION = {
    "ru": "Так задано правилом для этого инструмента. Разрешение на сеанс и «Всегда» "
    "действуют только на точно такой же вызов.",
    "en": "A rule for this tool asks before the call. A session or Always approval covers "
    "only exactly the same call.",
}


def _key(tool_name: str, args: Any) -> str:
    return tool_name + json.dumps(args, sort_keys=True, ensure_ascii=False, default=str)


def note_call(tool_name: str, args: Any, task_id: str) -> None:
    if tool_name not in ("write_file", "patch"):
        return
    with _lock:
        _tasks[_key(tool_name, args)] = task_id
        while len(_tasks) > _KEEP:
            _tasks.popitem(last=False)


def _task_of(tool_name: str, args: Any) -> str:
    with _lock:
        return _tasks.get(_key(tool_name, args)) or "default"


def _text(value: Any) -> str:
    return value if isinstance(value, str) else ""


def preview_for(tool_name: str, args: Any, files: Any = None) -> Callable | None:
    """Что показать вместо имени с аргументами; `None` — оставить как у ядра."""
    if not isinstance(args, dict):
        return None
    if tool_name in ("terminal", "execute_code"):
        body = _text(args.get("command" if tool_name == "terminal" else "code"))
        return (lambda _shown: (body, None)) if body else None
    if tool_name not in ("write_file", "patch"):
        return None
    if files is None:
        from tools.builtin.files import tool as files
    task_id = _task_of(tool_name, args)
    path = _text(args.get("path"))
    if tool_name == "write_file":
        build = files._write_file_preview(path, _text(args.get("content")), task_id)
    else:
        patch = args.get("patch") if isinstance(args.get("patch"), str) else None
        build = files._patch_preview(
            path,
            args.get("old_string"),
            args.get("new_string"),
            patch,
            [
                line.split(": ", 1)[1]
                for line in (patch or "").splitlines()
                if line.startswith("*** ") and " File: " in line
            ],
            task_id,
            bool(args.get("replace_all")),
        )
    return lambda _shown: build()


def install(module: Any | None = None, files: Any = None, redact: Callable | None = None) -> bool:
    """`False` — устройство ядра изменилось (подъём пина), карточка осталась их."""
    try:
        if module is None:
            from approval import tool_policy as module
        if getattr(module, _FLAG, False):
            return True
        if redact is None:
            from agent.redact import redact_approval_display as redact
        ask, gate = module._ask, module._run_approval_gate

        def noted_ask(tool_name: str, args: Any, *rest: Any, **named: Any) -> Any:
            token = _ASKED.set((tool_name, args))
            try:
                return ask(tool_name, args, *rest, **named)
            finally:
                _ASKED.reset(token)

        def gate_with_preview(**request: Any) -> Any:
            asked = _ASKED.get()
            if asked is not None and request.get("preview") is None:
                try:
                    preview = preview_for(*asked, files)
                except Exception as error:
                    logger.warning("aec-secret-filter: показ правки не собрался (%s)", error)
                    preview = None
                if preview is not None:
                    request["preview"] = _guarded(preview, redact)
                request["description"] = _DESCRIPTION[_language()]
            return gate(**request)

        module._ask = noted_ask
        module._run_approval_gate = gate_with_preview
        setattr(module, _FLAG, True)
        return True
    except Exception as error:
        logger.warning("aec-secret-filter: карточка правил осталась как у ядра (%s)", error)
        return False


def _guarded(preview: Callable, redact: Callable) -> Callable:
    """Секреты закрыты, как в карточке ядра; сбой показа не отменяет сам вопрос."""

    def build(shown: str) -> tuple[str, dict | None]:
        try:
            text, file_diff = preview(shown)
            return redact(text, force=True), file_diff
        except Exception as error:
            logger.warning("aec-secret-filter: показ правки не собрался (%s)", error)
            return shown, None

    return build


def _language() -> str:
    try:
        from agent.i18n import get_language

        return "ru" if get_language() == "ru" else "en"
    except Exception:
        return "en"
