"""Плагин ядра: секрет не уезжает в память ни одним из двух путей (задача 5.3).

Ставится в `$HERMES_HOME/plugins/aec-secret-filter/` (`runtime/register-secret-filter.mjs`).

ПУТЕЙ В ПАМЯТЬ ДВА, И ОНИ РАЗНЫЕ. Это выяснилось замером, а не чтением:

1. **Запись инструментом** — `memory` (слой 1) и `mem0_*` (слой 2). Её заказал
   агент, и её можно ОТКЛОНИТЬ: хук `pre_tool_call` умеет отказать в вызове
   любого инструмента, и это единственное место, откуда достаются оба слоя
   сразу — инструменты слоя 2 в реестре не значатся и ходят своей дорогой
   (`agent/tool_executor.py`: «These are not in the tool registry — route
   through MemoryManager»).

2. **Автоматическая запись хода** — её не заказывал никто: конец каждого
   неперебитого хода сам отправляет реплику человека и ответ агента в провайдера
   (`run_agent._sync_external_memory_for_turn` -> `MemoryManager.sync_all`).
   Вызова инструмента там нет, и хука тоже — поэтому второй путь закрывается
   ОБЁРТКОЙ их метода (см. :func:`install_sync_guard`), другого места нет.

ПОЧЕМУ НА ОДНОМ ПУТИ ОТКАЗ, А НА ДРУГОМ ВЫРЕЗАНИЕ. Отказ имеет смысл, когда есть
кому отказать: агент увидит его в своём же ходе и перескажет факт без значения —
так же ведёт себя их собственный сканер записей памяти. На автоматическом пути
заказчика нет, а выбросить ход целиком значит потерять все обычные факты,
сказанные рядом с секретом. Поэтому там значение вырезается, а ход едет дальше.

У ЯДРА ЭТОТ ХУК ЗАКРЫВАЕТСЯ ПРИ ТАЙМАУТЕ (`_HOOK_TIMEOUT_FAIL_CLOSED_HOOKS`), то
есть зависший фильтр запрещает запись, а не пропускает её. Нам это подходит:
цена ложного отказа — переписанная фраза, цена пропуска — секрет в памяти
навсегда.
"""

from __future__ import annotations

import json
import logging
from typing import Any

from . import (
    documents_env,
    full_speed,
    key_source,
    memory_facts,
    personalities,
    shipped_skills,
    sources_guard,
    tool_rule_card,
)
from .mem0_shared import install_mem0_backend
from .secrets import find_secrets, redact_secrets, refusal_message

logger = logging.getLogger(__name__)

# Инструменты, пишущие в память. `memory` — слой 1 (их встроенный), `mem0_*` —
# слой 2. Имена слоя 2 принадлежат их плагину и здесь не переименовываются
# (`docs/history/specs/agent-memory.md` §«Слой 2»).
_MEMORY_TOOLS = frozenset({"memory", "mem0_add", "mem0_update"})

# Поля, в которых у этих инструментов лежит текст. `operations` — пакетная форма
# их `memory`: без неё пакетная запись прошла бы мимо фильтра целиком.
_TEXT_FIELDS = ("content", "text", "old_text")


def _texts(args: Any) -> list[str]:
    if not isinstance(args, dict):
        return []

    out: list[str] = []
    for field in _TEXT_FIELDS:
        value = args.get(field)
        if isinstance(value, str) and value:
            out.append(value)

    operations = args.get("operations")
    if isinstance(operations, list):
        for op in operations:
            if isinstance(op, dict):
                out.extend(_texts(op))

    return out


# Задача 3G.10 (SPEC HX24). Сейф паролей браузера ядро 0.21.5 подключает вместе с
# браузером (`tools/browser_vault_tool.py::_check_vault_available`), и конфигом по
# одному инструменту он не снимается. Источники логинов закрыты `vault.*.enabled:
# false` (3.B6г), инструменты убраны за поиск (`tools.tool_search.defer`); вызов,
# если модель всё же его найдёт, отклоняется здесь. С ядра 0.22.0 пять
# `browser_vault_*` слиты в один `browser_vault` (задача T20.5): проверка по одному
# префиксу пропустила бы его — отклоняются оба вида имени.
_VAULT_TOOL = "browser_vault"
_VAULT_PREFIX = "browser_vault_"
_VAULT_REFUSAL = "Сейф паролей браузера в AECPilot не используется: вход на сайт выполняет человек."


def _on_pre_tool_call(
    tool_name: str = "", args: Any = None, task_id: str = "", **_: Any
) -> dict[str, str] | None:
    if tool_name == _VAULT_TOOL or tool_name.startswith(_VAULT_PREFIX):
        return {"action": "block", "message": _VAULT_REFUSAL}

    tool_rule_card.note_call(tool_name, args, task_id)
    # Задача T78 (UR52): папки источников — только для чтения (`sources_guard.py`).
    if tool_name in ("write_file", "patch"):
        return sources_guard.before_file_write(
            tool_name, args, resolve=sources_guard.core_resolver(task_id)
        )

    # Задача T20.11: правка поставляемого навыка — в копию в профиле (`shipped_skills.py`).
    if tool_name == "skill_manage":
        from hermes_constants import get_hermes_home

        return shipped_skills.before_skill_write(args, get_hermes_home())

    if tool_name not in _MEMORY_TOOLS:
        return None

    found: list[str] = []
    for text in _texts(args):
        for name in find_secrets(text):
            if name not in found:
                found.append(name)

    if not found:
        return None

    return {"action": "block", "message": refusal_message(found)}


_GUARD_FLAG = "_aec_secret_filter_installed"

#: Файл состояния, который пишет экран памяти (задача 5.4). Его ОТСУТСТВИЕ значит
#: «автозапись включена» — это умолчание ядра, и выключать его молча мы не вправе.
_AUTOWRITE_FILE = "aec-memory.json"


def autowrite_enabled() -> bool:
    """Разрешена ли автоматическая запись хода в память.

    ПОЧЕМУ ЭТО ВООБЩЕ ЗДЕСЬ. Спека требует переключателя автозаписи, а у ядра
    выключателя для этого пути НЕТ: конец хода уезжает в провайдера сам
    (`MemoryManager.sync_all`), без ключа конфига и без хука. Обёртка на воронке у
    нас уже стоит ради секретов — она же исполняет и решение человека.

    Читается на каждый ход нарочно: человек щёлкает переключателем в работающем
    приложении, и ждать перезапуска ядра ему незачем. Цена — чтение маленького
    файла рядом с вызовом модели.
    """
    try:
        from hermes_constants import get_hermes_home

        path = get_hermes_home() / _AUTOWRITE_FILE
    except Exception:  # pragma: no cover — ядро на месте всегда
        return True

    try:
        with open(path, encoding="utf-8") as handle:
            return json.load(handle).get("autowrite", True) is not False
    except FileNotFoundError:
        return True
    except Exception:
        # Мусор в файле — умолчание ядра, а не тихое выключение памяти.
        logger.warning("aec-secret-filter: %s не разобрался, автозапись оставлена включённой", path)
        return True


def _redact_messages(messages: Any) -> tuple[Any, list[str]]:
    """Вычищает `messages`, если их передали: провайдер может читать их вместо текста."""
    if not isinstance(messages, list):
        return messages, []

    found: list[str] = []
    out = []
    for message in messages:
        if isinstance(message, dict) and isinstance(message.get("content"), str):
            clean, hits = redact_secrets(message["content"])
            found.extend(name for name in hits if name not in found)
            message = {**message, "content": clean}
        out.append(message)

    return out, found


def install_sync_guard() -> bool:
    """Закрывает ВТОРОЙ путь записи — автоматический, без вызова инструмента.

    ЗАМЕРЕНО 2026-09-09 (`runtime/memory-autowrite-probe.mjs`): реплика «запомни:
    пароль от почты — Qwerty12345!, и ещё резерв 20%» уехала в слой 2 ЦЕЛИКОМ,
    паролем внутри, хотя фильтр на `pre_tool_call` стоял и был включён. Причина
    не в фильтре: автоматическую запись делает не инструмент, а конец хода —
    `run_agent._sync_external_memory_for_turn` -> `MemoryManager.sync_all` ->
    `Mem0MemoryProvider.sync_turn` -> `backend.add(..., infer=True)`. Вызова
    инструмента там нет, значит и хука нет: `VALID_HOOKS` на этом пути пуст,
    выключателя у него тоже нет, а их `sanitize_context` снимает только их
    собственные теги.

    ПОЭТОМУ ЗДЕСЬ ОБЁРТКА ИХ МЕТОДА, А НЕ ХУК — другого места просто не
    существует. Обёртка стоит на `MemoryManager.sync_all`, то есть на ВОРОНКЕ: её
    проходят все провайдеры, включая те, которых мы не знаем. Их код не
    правится, файл на диске не трогается — подменяется атрибут класса в нашем же
    процессе.

    Возвращает, встала ли обёртка. Не встала — значит их устройство изменилось
    (подъём пина), и об этом надо узнать из лога, а не из утечки.
    """
    try:
        from agent.memory_manager import MemoryManager
    except Exception as error:  # pragma: no cover — ядро на месте всегда
        logger.warning(
            "aec-secret-filter: нет agent.memory_manager (%s), автозапись НЕ закрыта", error
        )
        return False

    original = getattr(MemoryManager, "sync_all", None)
    if original is None:
        logger.warning("aec-secret-filter: у MemoryManager нет sync_all — автозапись НЕ закрыта")
        return False
    if getattr(original, _GUARD_FLAG, False):
        return True

    def sync_all(self, user_content, assistant_content, **kwargs):
        # Решение человека проверяется ПЕРВЫМ: выключенная автозапись означает,
        # что хода в памяти не будет вовсе, и вырезать в нём уже нечего.
        if not autowrite_enabled():
            logger.debug("aec-secret-filter: автозапись выключена человеком — ход не записан")
            return None

        clean_user, found_user = redact_secrets(user_content or "")
        clean_assistant, found_assistant = redact_secrets(assistant_content or "")
        found = found_user + [n for n in found_assistant if n not in found_user]

        if "messages" in kwargs:
            kwargs["messages"], found_messages = _redact_messages(kwargs["messages"])
            found.extend(name for name in found_messages if name not in found)

        if found:
            # Громко: ход записан НЕ ТЕМ текстом, который сказал человек, и это
            # должно быть видно в журнале, а не только по последствиям.
            logger.warning(
                "aec-secret-filter: из автозаписи хода вырезано значение (%s)", ", ".join(found)
            )

        return original(self, clean_user, clean_assistant, **kwargs)

    setattr(sync_all, _GUARD_FLAG, True)
    MemoryManager.sync_all = sync_all
    return True


# ── МАРШРУТ ФАКТА В СИСТЕМНОМ ПРОМПТЕ ─────────────────────────────────────────
# Текст короткий нарочно: он конкурирует не с пустотой, а с блоком плагина mem0,
# и чем он длиннее, тем меньше весит каждая его строка.
_MEMORY_ROUTING_SECTION = (
    "Память двухслойная, и слои принадлежат разному. Записка профиля уже стоит в "
    "контексте каждого хода — искать её инструментом не нужно.\n"
    "- Факт о ПРОЕКТЕ (решение, требование заказчика, значение по объекту) — "
    "в память проекта: `mem0_add`.\n"
    "- Факт о ЧЕЛОВЕКЕ (какой раздел он ведёт, как просит отвечать, чем "
    "пользуется) — в записку профиля: инструмент `memory`, цель `user`. "
    "Для такого факта `mem0_add` НЕВЕРЕН: память проекта живёт вместе с "
    "проектом, и предпочтение, записанное туда, на другом объекте исчезнет.\n"
    "- Решение, куда записывать, не зависит от того, что вернул поиск по "
    "памяти: найденное относится к проекту, а выбор слоя — к природе факта.\n"
    "- Уточнённое значение — заменой прежнего факта, а не вторым фактом рядом.\n"
    "- Через границу проекта факты не переносить: память проекта отделена "
    "механизмом, а не дисциплиной, и запомненное на другом объекте здесь не находится.\n"
    "- Значение ключа, пароля или токена в память не уедет: такая запись "
    "отклоняется целиком. Перескажите факт без самого значения."
)


# ── ПРОДУКТ ПОВЕРХ НЕСНИМАЕМЫХ ПРАВИЛ ЯДРА (задача 3G.12, SPEC UR42) ───────────────
# Три правила ядра продукт снять не может без форка (C1): абзац «You run on Hermes
# Agent…» с их документацией (`agent/prompt_builder.py`, HERMES_AGENT_HELP_GUIDANCE),
# «загружай навык, если он хоть немного подходит» (там же, указатель навыков) и
# «mem0_search перед любым ответом» (их плагин mem0). Разделы плагинов ядро ставит
# ПОСЛЕ указателя навыков и блоков памяти (`agent/system_prompt.py`, якорь
# `after_memory`), поэтому уточнение стоит ниже того, что уточняет.
#
# Английский — как у текста, который он уточняет. Отказ от эвала — решение
# владельца 2026-09-28 (AGENTS §9, вариант Б: «пока не с чем сравнивать»); вместо
# него — полный прогон приёмки на новом наборе (3G.27).
#
# Пункт «Project documents» — D-168 (решение владельца 2026-09-30): ядро 0.21.5
# прячет ЛЮБОЙ MCP-инструмент за tool_search (`tools/tool_search.py::
# is_deferrable_tool_name`), настройки «сервер виден сразу» нет. Имя в подсказке
# снимает шаг поиска. Эвал — отказ владельца того же дня; проверка — живые
# позиции приёмки с вопросами по документам ×3.
#
# Пункт «OS windows» — D-123 (решение владельца 2026-10-01): инструменты окна ОС
# набора `desktop_ui` ядро тоже держит отложенными, и модель отвечала «инструмент
# недоступен». Эвал — отказ владельца; проверка — вопрос без имени инструмента ×3.
#
# Пункт «MCP servers» — T108 (решение владельца 2026-11-30, PRODUCT UR23): обёртка
# `hermes` снова пропускает `mcp`, а «да» человека держит только это правило. Эвал —
# не нужен по решению владельца (правка промпта по его решению).
_PRODUCT_SECTION = (
    "Product context. You are the assistant of AECPilot; call the product AECPilot. "
    "Do not send the person to Hermes Agent or Nous Research documentation: that runtime is "
    "not something they operate (you may still read the hermes-agent skill to understand "
    "your own tools).\n"
    "- Skills: load a skill with skill_view when the task actually needs its procedure or "
    "tools, not for questions you can answer directly. This refines the skills guidance "
    "above.\n"
    "- Project memory: search it when the question may depend on earlier project decisions, "
    "client requirements or past discussions; skip the search for self-contained questions. "
    "This refines the memory guidance above.\n"
    "- Project documents: call mcp__aec_rag__rag_query via tool_call directly, no "
    "tool_search first; sources: mcp__aec_sources__sources_list, "
    "mcp__aec_sources__sources_tree, mcp__aec_sources__sources_read.\n"
    "- Source file the index lacks: mcp__aec_sources__sources_extract via tool_call "
    "first, then your own means. Source folders are read-only (terminal and execute_code "
    "too); save results in the vault.\n"
    "- @path:`…` in a message = a file or folder the person means.\n"
    "- OS windows: read_window_below, read_terminal, desktop_preview via tool_call directly.\n"
    "- MCP servers: `hermes mcp add|remove` in the terminal; first name the server (URL or "
    "command) and wait for the person's explicit yes in a new message, even if they asked."
)
# Stage 5 review: a server with a key (`--env`, `--auth header`) or another specialist's
# server is refused by `runtime/bin/hermes_gate.py`, whose refusal tells the agent to leave
# it to the person; the hint stays inside its budget (test_secret_filter.py).


STATUS_COMMAND = "aec-filter-status"
STATUS_LOADED = "aec-secret-filter: loaded"


def _status(_raw_args: str) -> str:
    return STATUS_LOADED


def register(ctx) -> None:
    ctx.register_hook("pre_tool_call", _on_pre_tool_call)
    install_sync_guard()
    # Задача T59: распознавание речи идёт в этом процессе — см. `full_speed.py`.
    full_speed.ask_full_speed()
    # Задача T128 (UR72): личность — только манера ответа, шуточных заготовок нет.
    personalities.install()
    # Задача T151 (UR80): экспорт отчёта — на библиотеках документов из поставки.
    documents_env.install()
    # Задача T149 (UR78): карточка правила «спрашивать» показывает правку, а не аргументы.
    tool_rule_card.install()
    # Задачи 3G.4 (D-157), T20.6: ключ памяти по имени переменной — см. `mem0_shared.py`;
    # один клиент Mem0 на папку (D-111) с плагина 1.3.0 держат они сами.
    install_mem0_backend()
    # Задача 3H.20 (D-190): список и удаление фактов без остановки ядра — см.
    # `memory_facts.py`. Не встала — окно скажет, что список недоступен.
    try:
        ctx.register_command(
            memory_facts.COMMAND,
            memory_facts.handle,
            description="AECPilot: факты памяти проекта (list | delete <id>)",
            args_hint="list | delete <id>",
        )
    except Exception as error:
        logger.warning("aec-secret-filter: команда фактов памяти не встала (%s)", error)
    # Задача 3I.2 (D-195): ключи провайдеров — в секреты каждого профиля, иначе
    # при специалистах (мультиплекс) MCP `aec-rag` и Mem0 остаются без ключа. См.
    # `key_source.py`.
    try:
        ctx.register_secret_source(key_source.build_source())
    except Exception as error:
        logger.warning("aec-secret-filter: источник ключей не встал (%s)", error)

    # ПОЧЕМУ ПРАВИЛО ЖИВЁТ ЗДЕСЬ, А НЕ ТОЛЬКО В ПРОЕКТНОМ `AGENTS.md`.
    #
    # Замерено эвалом 5.6: правило из проектного файла агент выполнял в одном
    # прогоне из трёх — факт о человеке уезжал в память проекта, где он привязан
    # к объекту и на другом исчезает. Причина не в формулировке: у плагина mem0
    # СВОЙ блок в системном промпте («You have persistent memory of this user…
    # mem0_add to store facts»), он про проектную ось не знает и тянет туда всё.
    # Проектный файл лежит в промпте НИЖЕ и спорит из неудобного места.
    #
    # `register_system_prompt_section` ставит наш текст В ТОТ ЖЕ промпт, рядом с
    # их блоком. Это и есть ответ на развилку отчёта `memory-smoke.md`: менять
    # `SOUL.md` не нужно — вайвер владельца на тот файл держится ровно на том, что
    # там нет инструкций о поведении.
    #
    # Мягко: если точки расширения не окажется (подъём пина), правило остаётся
    # только в проектном файле — это хуже, но не поломка.
    register_section = getattr(ctx, "register_system_prompt_section", None)
    if register_section is None:
        logger.warning(
            "aec-secret-filter: нет register_system_prompt_section — "
            "маршрут факта остался только в AGENTS.md"
        )
    else:
        for section_id, text in (
            ("aec-product", _PRODUCT_SECTION),
            ("aec-memory-routing", _MEMORY_ROUTING_SECTION),
        ):
            try:
                register_section(section_id, text)
            except Exception as error:
                logger.warning("aec-secret-filter: секция %s не встала (%s)", section_id, error)

    # Задача T20.10 (решение владельца 2026-10-16). ПОСЛЕДНЕЙ строкой: ядро 0.22
    # молча выбрасывает плагин, чей импорт и `register()` не уложились в
    # `plugins.load_timeout_seconds`, — вместе со всем, что он успел
    # зарегистрировать, а поздние регистрации игнорирует. Значит, эта команда
    # есть у ядра, только если загрузка дошла до конца в срок: по ней главный
    # процесс проверяет фильтр перед первым ходом и без него ход не начинает.
    # Не встала — сторож не найдёт команду и ходы не пустит: отказ в закрытую сторону.
    try:
        ctx.register_command(
            STATUS_COMMAND,
            _status,
            description="AECPilot: фильтр секретов загружен",
            args_hint="",
        )
    except Exception as error:
        logger.warning("aec-secret-filter: команда состояния не встала (%s)", error)
