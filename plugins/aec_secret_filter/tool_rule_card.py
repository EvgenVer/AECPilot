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
import os
import threading
from collections import OrderedDict
from collections.abc import Callable
from typing import Any

logger = logging.getLogger(__name__)

_FLAG = "_aec_tool_rule_card"
_ASKED: contextvars.ContextVar[tuple[str, Any, str] | None] = contextvars.ContextVar(
    "aec_tool_rule_asked", default=None
)

#: Правило ядро читает без номера задачи, а относительный путь без него не разрешить. Номер
#: знает хук `pre_tool_call` — он идёт прямо перед правилом, но, возможно, в другом потоке.
_KEEP = 64
_tasks: OrderedDict[str, set[str]] = OrderedDict()
_lock = threading.Lock()

_DESCRIPTION = {
    "ru": "Так задано правилом{rule}. Разрешение на сеанс и «Всегда» "
    "действуют только на точно такой же вызов.",
    "en": "A rule{rule} asks before the call. A session or Always approval covers "
    "only exactly the same call.",
}

#: Что ещё меняет выполнение команды. Остальные аргументы идут под своими именами: показать
#: незнакомое лучше, чем скрыть.
_ARGUMENTS = {
    "ru": {
        "workdir": "папка",
        "background": "в фоне",
        "pty": "в окне терминала",
        "timeout": "предел времени, с",
    },
    "en": {"workdir": "folder", "background": "in the background", "pty": "in a terminal"},
}
_YES = {"ru": "да", "en": "yes"}


def _key(tool_name: str, args: Any) -> str:
    return tool_name + json.dumps(args, sort_keys=True, ensure_ascii=False, default=str)


def note_call(tool_name: str, args: Any, task_id: str) -> None:
    if tool_name not in ("write_file", "patch"):
        return
    with _lock:
        key = _key(tool_name, args)
        _tasks.setdefault(key, set()).add(task_id)
        _tasks.move_to_end(key)
        while len(_tasks) > _KEEP:
            _tasks.popitem(last=False)


def _task_of(tool_name: str, args: Any) -> str | None:
    """`None` — задача неизвестна или одинаковый вызов сделали две: относительный путь у них
    ведёт в разные папки, и сравнение показало бы чужой файл."""
    with _lock:
        known = _tasks.get(_key(tool_name, args)) or set()
        return next(iter(known)) if len(known) == 1 else None


def _text(value: Any) -> str:
    return value if isinstance(value, str) else ""


_ARGUMENT_LIMIT = 400


def _command(tool_name: str, args: dict[str, Any]) -> str:
    """Команда целиком и всё, что задано вместе с ней: папка запуска, фон, предел времени."""
    name = "command" if tool_name == "terminal" else "code"
    body = _text(args.get(name))
    if not body:
        return ""
    language = _language()
    extra = []
    for key, value in args.items():
        if key == name or value is None or value is False or value == "":
            continue
        shown = _YES[language] if value is True else value
        if not isinstance(shown, str):
            shown = json.dumps(shown, ensure_ascii=False, default=str)
        # Одна строка на аргумент: перенос в значении не выдаст себя за соседний.
        shown = " ".join(shown.split())
        # Длинное значение не сдвигает саму команду за край карточки; сколько скрыто — сказано.
        if len(shown) > _ARGUMENT_LIMIT:
            shown = f"{shown[:_ARGUMENT_LIMIT]}… (+{len(shown) - _ARGUMENT_LIMIT})"
        extra.append(f"# {_ARGUMENTS[language].get(key, key)}: {shown}")
    return "\n".join([*extra, body])


def preview_for(tool_name: str, args: Any, files: Any = None) -> Callable | None:
    """Что показать вместо имени с аргументами; `None` — оставить как у ядра."""
    if not isinstance(args, dict):
        return None
    if tool_name in ("terminal", "execute_code"):
        body = _command(tool_name, args)
        return (lambda _shown: (body, None)) if body else None
    if tool_name not in ("write_file", "patch"):
        return None
    if files is None:
        from tools.builtin.files import tool as files
    path = _text(args.get("path"))
    task_id = _task_of(tool_name, args)
    if task_id is None:
        if not os.path.isabs(path):
            return None
        task_id = "default"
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
            rules = named.get("rules", rest[-1] if rest else "")
            token = _ASKED.set((tool_name, args, rules if isinstance(rules, str) else ""))
            try:
                return ask(tool_name, args, *rest, **named)
            finally:
                _ASKED.reset(token)

        def gate_with_preview(**request: Any) -> Any:
            asked = _ASKED.get()
            if asked is not None and request.get("preview") is None:
                try:
                    preview = preview_for(asked[0], asked[1], files)
                except Exception as error:
                    logger.warning("aec-secret-filter: показ правки не собрался (%s)", error)
                    preview = None
                if preview is not None:
                    request["preview"] = _guarded(preview, redact)
                rule = f" «{asked[2]}»" if asked[2] else ""
                request["description"] = _DESCRIPTION[_language()].replace("{rule}", rule)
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
