"""Личности — только манера ответа, без шуточных заготовок (задача T128, UR72).

У ядра личность — это текст, который дописывается к системному промпту последним. Отсюда две
правки в его же модуле, в памяти процесса (файлы ядра не трогаем):

* шуточные заготовки («пират», «кошкодевочка» и прочие) убраны из списка встроенных — тогда их
  нет нигде: ни в окне, ни в команде `/personality`, ни у ботов. Свою личность с таким именем
  человек создать может;
* перед текстом любой личности стоит оговорка, что роль, правила и требования к источникам
  действуют по-прежнему: иначе «отвечай коротко» последней строкой спорило бы с правилом
  показывать источник.
"""

from __future__ import annotations

import logging
from typing import Any

logger = logging.getLogger(__name__)

JOKES = (
    "kawaii",
    "catgirl",
    "pirate",
    "shakespeare",
    "surfer",
    "noir",
    "uwu",
    "philosopher",
    "hype",
)

MANNER_ONLY = (
    "Ниже — только манера ответа, которую выбрал человек. Роль, правила, язык, проверка "
    "расчётов и ссылки на источники из основных инструкций действуют без изменений; если "
    "манера им противоречит, главнее они."
)

_FLAG = "_aec_manner_only"


def install(module: Any | None = None) -> bool:
    """Обе правки; `False` — устройство ядра изменилось (подъём пина), об этом скажет лог."""
    try:
        if module is None:
            from hermes_cli import personality as module
        for name in JOKES:
            module.BUILTIN_PERSONALITIES.pop(name, None)
        original = module.render_personality_prompt
        if getattr(original, _FLAG, False):
            return True

        def render(value: Any) -> str:
            text = original(value)
            return f"{MANNER_ONLY}\n\n{text}" if text else ""

        setattr(render, _FLAG, True)
        module.render_personality_prompt = render
        return True
    except Exception as error:
        logger.warning("aec-secret-filter: личности остались как у ядра (%s)", error)
        return False
