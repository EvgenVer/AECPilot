"""Сверка дословной выдержки с текстом источника (SPEC UR26, задача 3.30).

Матчер — **чужой**: `quote_in_evidence` из скила `grounded-citations`, который
ставится вместе с ядром. Здесь только его поиск на диске и загрузка; ни строчки
его логики не скопировано и не переписано.

Почему именно так, а не копией: их функция нечувствительна к регистру, к
переносам строк и к markdown-разметке (ссылка `[текст](url)` в извлечённом
тексте схлопывается до `текст`, символы `*_`~` снимаются). Это ровно та
тонкость, из-за которой самодельный матчер отвергал бы верные цитаты, — а
отвергнутая верная цитата хуже пропущенной неверной: она учит не доверять
проверке.

Скила на машине нет — проверка отвечает «недоступна», а не «ок». Молчаливое
«ок» при отсутствующем матчере убирает гарантию, оставляя её вид.
"""

from __future__ import annotations

import hashlib
import json
import os
import re
import sys
from collections.abc import Sequence
from dataclasses import dataclass
from functools import lru_cache
from pathlib import Path
from types import ModuleType

SKILL_SCRIPT = Path("skills") / "research" / "grounded-citations" / "scripts" / "sources.py"

#: The skill's scripts as the pinned core ships them (sha256). The profile's skill
#: folder is writable by the agent, and a matcher rewritten to pass everything would
#: switch UR26 off silently (full review 2026-12-02, L30). A pin lift changes them:
#: `test_the_pinned_skill_is_the_one_the_core_ships` says so against the checkout.
#: The order is the order of loading: a file imports only those above it.
PINNED_SKILL_FILES = {
    "_hermes_home.py": "e2fba7b30ee22afdb21e8411b6a18431da6efc9ec3ef55e2223481bf906f4376",
    "citation_provenance.py": "03a13692e842b0798f860bb5b08fa7020f10d1142a4e6e08dce5b5e434dba6a2",
    "citation_ledger.py": "e979e88144a4de802eebd5530e3f08da7c8bf04f3d55e2ba0f1d7537a2332250",
    "citation_reports.py": "2926d1d530d7ecab4e383ae6b0c818f5c49a72114bc73d36220819f94bd5766f",
    "sources.py": "0405a2279f70912446b1cc3505d12c9cd4c537e007655934e717dcf692c040f0",
}


class EvidenceUnavailable(RuntimeError):
    """Матчер не найден. Отдельный тип, чтобы вызывающий не спутал «не совпало»
    с «нечем сверять» — это разные ответы человеку."""


def hermes_home() -> Path:
    """Домашний каталог ядра.

    `AEC_HERMES_HOME` ставит наш регистратор (`runtime/register-aec-rag.mjs`):
    ядро вычищает своё окружение, прежде чем запустить MCP-сервер
    (`tools/mcp_tool._build_safe_env`), поэтому его собственный `HERMES_HOME`
    сюда не доезжает. Остальные два варианта — на случай запуска сервера руками.
    """
    for name in ("AEC_HERMES_HOME", "HERMES_HOME"):
        value = os.environ.get(name, "").strip()
        if value:
            return Path(value)
    return Path.home() / ".hermes"


def _module_from(name: str, path: Path, source: bytes) -> ModuleType:
    """A module compiled from these exact bytes — never from a `__pycache__` file, which an
    import may take instead of the source when its recorded mtime and size match."""
    module = ModuleType(name)
    module.__file__ = str(path)
    code = compile(source, str(path), "exec", dont_inherit=True)
    exec(code, module.__dict__)  # noqa: S102 - the bytes were checked against the pin
    return module


def _load(path: Path, sources: dict[str, bytes]) -> ModuleType:
    # Их скрипт сам добавляет свой каталог в sys.path и импортирует соседние файлы. Review of
    # the L30 fix: all of them run from the bytes that were hashed, each neighbour put in
    # `sys.modules` before the file that imports it, so nothing is read from the disk.
    neighbours = [name for name in sources if name != path.name]
    saved = {Path(name).stem: sys.modules.get(Path(name).stem) for name in neighbours}
    try:
        for name in neighbours:
            stem = Path(name).stem
            sys.modules[stem] = _module_from(stem, path.parent / name, sources[name])
        module = _module_from("aec_grounded_citations", path, sources[path.name])
    except EvidenceUnavailable:
        raise
    except Exception as error:  # noqa: BLE001 - any failure of their script is «unavailable»
        raise EvidenceUnavailable(f"не удалось загрузить {path}: {error}") from error
    finally:
        for stem, before in saved.items():
            if before is None:
                sys.modules.pop(stem, None)
            else:
                sys.modules[stem] = before
    sys.modules["aec_grounded_citations"] = module
    return module


@lru_cache(maxsize=4)
def _matcher(root: str):
    path = Path(root) / SKILL_SCRIPT
    if not path.is_file():
        raise EvidenceUnavailable(
            f"скил grounded-citations не найден: нет {path}. "
            "Он ставится вместе с ядром; без него сверять выдержки нечем."
        )
    sources: dict[str, bytes] = {}
    for name, digest in PINNED_SKILL_FILES.items():
        try:
            sources[name] = (path.parent / name).read_bytes()
        except OSError:
            sources[name] = b""
        if hashlib.sha256(sources[name]).hexdigest() != digest:
            raise EvidenceUnavailable(
                f"скил grounded-citations изменён: {path.parent / name} не совпадает с "
                "версией ядра. Сверка с изменённым скриптом не была бы проверкой."
            )
    module = _load(path, sources)
    matcher = getattr(module, "quote_in_evidence", None)
    if matcher is None:
        raise EvidenceUnavailable(
            f"{path}: в скиле нет функции quote_in_evidence — вероятно, донор её переименовал"
        )
    return matcher


#: Короче — не выдержка, а оборот речи («класса «В»»). Порог общий для обоих
#: рубежей: разойдись они, инструмент принимал бы то, что показ пометит.
MIN_WORDS = 4


@dataclass(frozen=True)
class Quote:
    """Выдержка, найденная в тексте ответа: сама фраза и её место в строке.

    Место нужно интерфейсу: пометка ставится на конкретный кусок текста, а
    одинаковых фраз в ответе может быть две.
    """

    text: str
    start: int
    end: int

    def citation(self, citations: Sequence) -> object | None:
        """Ближайшая ссылка ПЕРЕД выдержкой — так их и ставит скил.

        `None` до первой ссылки: такая выдержка сверяется со всем, что ответ
        процитировал (см. `run_check_quotes`).
        """
        preceding = [item for item in citations if item.start < self.start]
        return preceding[-1] if preceding else None


# Выдержка — «ёлочки» или обычные кавычки. Внутри не бывает переноса абзаца:
# незакрытая кавычка иначе съедала бы половину ответа и помечала бы её целиком.
_QUOTE = re.compile(r"«([^»\n]{10,400})»|\"([^\"\n]{10,400})\"")

MIN_QUOTE_WORDS = 4


def find_quotes(answer: str) -> list[Quote]:
    """Выдержки в тексте ответа.

    Короче четырёх слов — не выдержка, а оборот речи («класса «В»»), и метить
    такие значило бы засыпать человека пометками там, где никто ничего не
    утверждал.
    """
    found: list[Quote] = []
    for match in _QUOTE.finditer(answer):
        group = 1 if match.group(1) is not None else 2
        text = (match.group(group) or "").strip()
        if len(text.split()) >= MIN_WORDS:
            found.append(Quote(text=text, start=match.start(group), end=match.end(group)))
    return found


def chunk_text(conn, citation) -> str:
    """Текст того места, на которое показывает ссылка.

    Доказательство берётся ОТСЮДА, а не из того, что прислала модель: иначе
    сверка сводится к сравнению текста с самим собой.

    Локатор сужает выборку, но его отсутствие не делает ссылку негодной — файл
    целиком тоже адрес (и якорь, которого формат не поддерживает, уже снят
    `sanitize_locator`, решение D-25). Тогда сверяем по всему файлу: выдержка,
    которой нет нигде в документе, выдумана независимо от страницы.

    Место названо, но такого в файле нет (`#p999` у двухстраничного PDF) — это
    неверная ссылка, а не «весь файл»: доказательства нет (полное ревью
    2026-12-02, L27).
    """
    rows = conn.execute(
        "SELECT locator, text FROM chunks WHERE source_id = ? AND rel_path = ?",
        (citation.source_id, citation.rel_path),
    ).fetchall()
    if not rows:
        return ""
    wanted = dict(citation.locator or {})
    matching = [text for stored, text in rows if _locator_matches(json.loads(stored), wanted)]
    if not wanted:
        return "\n".join(text for _, text in rows)
    return "\n".join(matching)


def _locator_matches(stored: dict, wanted: dict) -> bool:
    if not wanted:
        return True
    if "page" in wanted:
        return stored.get("page") == wanted["page"]
    if "sheet" in wanted:
        return stored.get("sheet") == wanted["sheet"]
    if "heading" in wanted:
        return str(stored.get("heading", "")).startswith(str(wanted["heading"])[:40])
    return True


def check_quote(quote: str, evidence: str) -> dict[str, object]:
    """«Есть ли эта фраза в тексте источника».

    Слишком короткая выдержка отбивается до матчера: три слова совпадают у
    половины документа, и такая «проверка» подтверждала бы что угодно. Их
    скрипт держит порог в три слова; здесь четыре — по замеру 3.22 короткие
    куски вроде «из стали С235» и были тем, чем подпирались неверные ответы.
    """
    text = " ".join((quote or "").split())
    if len(text.split()) < MIN_WORDS:
        return {
            "ok": False,
            "reason": f"выдержка короче {MIN_WORDS} слов — по такой ничего не проверишь",
        }
    if not (evidence or "").strip():
        return {"ok": False, "reason": "текст источника пуст — сверять не с чем"}

    if _matcher(str(hermes_home()))(text, evidence):
        return {"ok": True, "reason": "фраза найдена в тексте источника"}
    return {
        "ok": False,
        "reason": (
            "этой фразы в тексте источника нет. Не подгоняйте формулировку — "
            "скопируйте настоящую фразу из фрагмента или не приводите выдержку"
        ),
    }
