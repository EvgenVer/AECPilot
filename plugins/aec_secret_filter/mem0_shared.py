"""Бэкенд Mem0 с ключом по имени переменной (задачи 3G.4/D-157, 3F.D2/D-111, T20.6).

ЧТО ЗДЕСЬ БЫЛО И ПОЧЕМУ ЧАСТИ ЭТОГО БОЛЬШЕ НЕТ. До ядра 0.22 плагин Mem0 заводил
`OSSBackend` — а с ним встроенный qdrant — на КАЖДОГО агента, и второй агент
процесса получал «Storage folder … is already accessed by another instance of
Qdrant client» (D-111, замерено 2026-09-23 и 2026-09-28). Здесь стояла наша
фабрика: один клиент на папку, закрытие по счётчику. С плагина `mem0ai/mem0` 1.3.0
(ядро 0.22, задача T20.6) то же делают они сами: `_backend._LOCAL_QDRANT_MEMORIES`
держит одного владельца на путь, `users` — счётчик, вызовы идут под его замком
(замерено `runtime/mem0-shared-client-probe.py`: второй клиент открывается без
конфликта, 50 записей из потоков без ошибок). Наша фабрика поверх их класса
ломала его: их код зовёт `OSSBackend._reject_dimension_mismatch` атрибутом
модуля, а там была функция. Поэтому деления больше нет.

ЧТО ОСТАЛОСЬ — КЛЮЧ ПО ИМЕНИ ПЕРЕМЕННОЙ. Их LLM и эмбеддер для Mem0 берут ключ
только из `OPENAI_API_KEY` (`_backend.OSSBackend._provider_block`,
`_openai_llm.DirectOpenAILLM`), имя переменной не настраивается. Адрес подменить
можно (`openai_base_url`), ключ — нет. Поэтому `mem0.json` несёт ИМЯ переменной
(`api_key_env`), а ключ подставляется здесь, в памяти процесса, через их область
секретов профиля (`agent.secret_scope.get_secret`). Нет ключа — отказ с именем
переменной: иначе эмбеддер молча взял бы `OPENAI_API_KEY` и отправил ключ OpenAI
на адрес другого провайдера.

Точка подмены — `_backend.OSSBackend`, который их `Mem0MemoryProvider.
_create_backend` берёт атрибутом модуля в момент вызова. Кладётся туда наследник,
а не функция: их код внутри модуля обращается к статическим методам класса по
имени. Точку сверяет `runtime/mem0-shared-client-contract.test.mjs`.
"""

from __future__ import annotations

import logging
import os
import sys
from collections.abc import Callable
from types import SimpleNamespace
from typing import Any

from . import mem0_move

logger = logging.getLogger(__name__)

_GUARD_FLAG = "_aec_keyed_mem0_backend"


def storage_key(oss_config: dict) -> str | None:
    """Путь папки встроенного qdrant (нормализованный); None — хранилище сервером."""
    vector_store = (oss_config or {}).get("vector_store") or {}
    path = (vector_store.get("config") or {}).get("path")
    if not path:
        return None
    return os.path.normcase(os.path.abspath(os.path.expanduser(str(path))))


# Ключ своего сервера эмбеддингов (задача T127): его выдаёт приложение процессу ядра, это не
# секрет профиля — из области секретов другого бота он не виден.
LOCAL_KEY_ENV = "AEC_LOCAL_EMBEDDINGS_KEY"


def _secret(name: str) -> str:
    if name == LOCAL_KEY_ENV:
        return os.environ.get(name, "")
    try:
        from agent.secret_scope import get_secret
    except Exception:  # вне ядра (тесты) — окружение процесса
        return os.environ.get(name, "")
    return get_secret(name, "") or ""


def with_keys_from_env(oss_config: dict, secret: Callable[[str], str] = _secret) -> dict:
    """Копия конфига, где `api_key_env` блоков llm/embedder заменён ключом."""
    if not isinstance(oss_config, dict):
        return oss_config
    out = dict(oss_config)
    for section in ("llm", "embedder"):
        block = out.get(section)
        if not isinstance(block, dict) or not isinstance(block.get("config"), dict):
            continue
        config = dict(block["config"])
        name = config.pop("api_key_env", None)
        if name == "":
            # Задача T80: свой адрес без ключа. Заглушка, а не пусто: пустой ключ
            # их клиент OpenAI заменил бы на OPENAI_API_KEY из окружения.
            config.setdefault("api_key", "no-key")
            out[section] = {**block, "config": config}
            continue
        if not name:
            continue
        if not config.get("api_key"):
            value = secret(str(name))
            if not value:
                raise ValueError(f"нет ключа провайдера памяти: переменная {name} не задана")
            config["api_key"] = value
        out[section] = {**block, "config": config}
    return out


_OTHER_CONFIG = "Local Qdrant storage is already open with a different"


def _switch_owner(backend: Any, original: type, oss_config: dict) -> None:
    """Открывает папку заново с новой моделью — под теми, кто её уже держит (задача T127).

    Их код отказывает: «already open with a different … configuration», пока не
    закроются прежние разговоры. Настройка памяти у нас одна на профиль, поэтому
    прежние должны перейти на новую, а не новые — ждать. Прежний владелец остаётся тем
    же объектом (у него замок и счётчик), меняются его `memory` и `config`."""
    module = sys.modules[original.__module__]
    owners = module._LOCAL_QDRANT_MEMORIES
    path = backend._local_path
    owner = owners[path]
    # Порядок замков — как в их `close`: сначала владелец, потом общий.
    with owner.lock, module._LOCAL_QDRANT_LOCK:
        previous = owner.memory, owner.config
        owners.pop(path, None)
        original._close_memory(SimpleNamespace(_memory=owner.memory))
        try:
            original.__init__(backend, oss_config)
            made = backend._owner
            owner.memory, owner.config = made.memory, made.config
        except Exception:
            dims = previous[1]["vector_store"]["config"].get("embedding_model_dims")
            owner.memory = original._create_memory(previous[1], dims)
            owners[path] = owner
            raise
        owner.users += 1
        owners[path] = owner
        backend._owner, backend._lock = owner, owner.lock


def keyed_backend(original: type, move_facts: bool = True) -> type:
    """Наследник их `OSSBackend`: ключ по имени переменной; смена модели без закрытия
    разговоров; факты, записанные другой моделью, пересчитываются (`mem0_move.py`)."""

    class KeyedOSSBackend(original):  # type: ignore[misc, valid-type]
        def __init__(self, oss_config: dict, _move: bool = move_facts) -> None:
            resolved = with_keys_from_env(oss_config)
            try:
                super().__init__(resolved)
            except ValueError as error:
                if not str(error).startswith(_OTHER_CONFIG) or not self._same_profile():
                    raise
                _switch_owner(self, original, resolved)
            path = getattr(self, "_local_path", None)
            if _move and path:
                self._mover = mem0_move.start(path, lambda: type(self)(oss_config, _move=False))

        def _same_profile(self) -> bool:
            from hermes_constants import get_hermes_home

            owners = sys.modules[original.__module__]._LOCAL_QDRANT_MEMORIES
            owner = owners.get(self._local_path)
            return owner is not None and owner.profile == os.path.realpath(get_hermes_home())

        # Их поле; у общей папки память — та, что у владельца СЕЙЧАС, а не при открытии.
        @property
        def _memory(self) -> Any:
            owner = getattr(self, "_owner", None)
            return owner.memory if owner else self.__dict__.get("_own_memory")

        @_memory.setter
        def _memory(self, value: Any) -> None:
            if not getattr(self, "_owner", None):
                self.__dict__["_own_memory"] = value

    KeyedOSSBackend.__name__ = original.__name__
    KeyedOSSBackend.__qualname__ = original.__qualname__
    setattr(KeyedOSSBackend, _GUARD_FLAG, True)
    return KeyedOSSBackend


def install_mem0_backend(move_facts: bool = True) -> bool:
    """Ставит наследника на место их `OSSBackend`. Возвращает, встал ли он.
    `move_facts=False` — для короткого процесса: пересчёт в нём не успел бы."""
    try:
        from plugins.memory import import_provider_module

        backend_mod = import_provider_module("mem0", "_backend")
    except Exception as error:
        logger.warning(
            "aec-secret-filter: нет модуля бэкенда mem0 (%s) — ключ по имени не встал", error
        )
        return False
    original = getattr(backend_mod, "OSSBackend", None)
    if not isinstance(original, type):
        logger.warning("aec-secret-filter: у mem0 нет класса OSSBackend — ключ по имени не встал")
        return False
    if not hasattr(backend_mod, "_LOCAL_QDRANT_MEMORIES"):
        # Их общий клиент на папку исчез — D-111 вернётся: вторая сессия процесса
        # потеряет память. Сверять при подъёме пина плагина.
        logger.warning("aec-secret-filter: у mem0 нет общего клиента на папку — D-111 вернётся")
    if getattr(original, _GUARD_FLAG, False):
        return True
    backend_mod.OSSBackend = keyed_backend(original, move_facts)
    return True
