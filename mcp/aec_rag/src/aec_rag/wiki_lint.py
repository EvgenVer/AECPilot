"""Проверка вики (задача 4.11; режим графа — задача T133).

Пять проверок из ``docs/history/specs/wiki.md`` §Lint и шестая для вики в режиме графа
(``skills/aec-wiki/references/typed-graph.md`` §7), и все — механические. Это и есть
причина, по которой они здесь, а не в инструкции скилу: «проверь, что все ссылки
ведут куда-то» модель выполняет добросовестно ровно до той страницы, на которой
устанет, и никогда не скажет, где именно устала.

Отчёт разложен по серьёзности, потому что чинить всё сразу никто не будет:
битая ссылка ломает навигацию сегодня, сирота — это упущение, а открытое
противоречие вообще не дефект вики, а вопрос к инженеру.
"""

from __future__ import annotations

import re
import sqlite3
from dataclasses import dataclass
from pathlib import Path

from aec_rag.wiki import stale_snapshots

#: Обязательные поля заголовка содержательной страницы (``docs/history/specs/wiki.md``).
REQUIRED_FIELDS = ("title", "type", "tags", "sources", "updated")

#: Типы страниц. Служебные (``index``, ``log``, ``schema``, ``readme``, ``raw``)
#: живут по своим правилам и полный заголовок не несут.
CONTENT_TYPES = ("entity", "concept", "comparison", "query")
SERVICE_TYPES = ("index", "log", "schema", "readme", "raw")

#: Служебные файлы: на них не ссылаются, и сиротами они не бывают.
SERVICE_FILES = ("index.md", "log.md", "schema.md")

WIKILINK = re.compile(r"\[\[([^[\]\n|]+)(?:\|[^[\]\n]*)?\]\]")
CONTRADICTION = re.compile(r"^#{2,}\s*Противоречие", re.MULTILINE)
RESOLVED = re.compile(r"Действующая редакция:\s*\S")


@dataclass(frozen=True)
class Finding:
    """Одна находка. ``page`` — путь от корня vault."""

    detail: str
    kind: str
    page: str
    severity: str

    def as_dict(self) -> dict[str, str]:
        return {
            "detail": self.detail,
            "kind": self.kind,
            "page": self.page,
            "severity": self.severity,
        }


def parse_frontmatter(text: str) -> dict[str, str]:
    """Плоский разбор YAML-заголовка: ``key: value`` до второго ``---``.

    Свой, а не библиотечный: заголовок страницы вики — десяток плоских строк,
    которые пишет агент по образцу из скила, и тащить YAML ради них дороже, чем
    прочитать. Значение возвращается строкой как есть — проверкам нужно только
    «есть или нет» и «пусто или нет».
    """
    lines = text.split("\n")
    if not lines or lines[0].strip() != "---":
        return {}

    fields: dict[str, str] = {}
    current = ""
    for line in lines[1:]:
        if line.strip() == "---":
            break

        # Список блоком — `sources:` и на следующих строках `  - "…"`. Форма
        # такая же законная, как `[a, b]` в строке, и модель пишет то одну, то
        # другую. Не собирать её значило бы объявлять поле пустым там, где оно
        # заполнено, — эту ошибку нашёл эвал 4.14 на живом ответе.
        if line.startswith((" ", "\t", "-")):
            item = line.strip().lstrip("-").strip()
            if current and item:
                fields[current] = f"{fields[current]}, {item}".strip(", ")
            continue

        key, sep, value = line.partition(":")
        if sep:
            current = key.strip()
            fields[current] = value.strip()
    return fields


def _page_key(name: str) -> str:
    """Как страницы сопоставляются со ссылками: по имени файла без пути и
    расширения, без учёта регистра — так же, как это делает переход в
    редакторе (задача 4.6)."""
    return name.removesuffix(".md").strip().lower()


FENCED = re.compile(r"```.*?```", re.DOTALL)
INLINE_CODE = re.compile(r"`[^`\n]*`")


def _body(text: str) -> str:
    """Текст без заголовка и без кода.

    Заголовок отброшен, потому что `sources` в нём — не ссылки. Код отброшен,
    потому что пример `[[Страница]]` в обратных кавычках — это рассказ о
    ссылках, а не ссылка; иначе сама `SCHEMA.md`, объясняющая правило, вечно
    висела бы в отчёте с битой ссылкой на `[[…]]`.
    """
    if text.startswith("---"):
        end = text.find("\n---", 3)
        if end != -1:
            text = text[end + 4 :]
    return INLINE_CODE.sub(" ", FENCED.sub(" ", text))


#: Раздел ``SCHEMA.md``, с которым вики работает в режиме графа. Его пишет агент после
#: согласия человека; английское имя — из навыка-основы.
RELATIONS_SECTION = re.compile(r"^##\s+(?:Связи|Relations)\s*$", re.MULTILINE | re.IGNORECASE)


def relation_schema(schema: str) -> dict[str, tuple[str, str]] | None:
    """Таблица связей из ``SCHEMA.md``: имя → (тег «от», тег «к»). ``None`` — раздела нет,
    вики не в режиме графа."""
    opened = RELATIONS_SECTION.search(schema)
    if opened is None:
        return None
    section = schema[opened.end() :]
    closed = re.search(r"^##\s", section, re.MULTILINE)
    if closed:
        section = section[: closed.start()]

    rows = [
        [cell.strip().strip("`") for cell in line.strip().strip("|").split("|")]
        for line in section.split("\n")
        if line.strip().startswith("|")
    ]
    # Первая строка таблицы — заголовок, вторая — черта под ним.
    return {row[0].upper(): (row[1], row[2]) for row in rows[2:] if len(row) >= 3 and row[0]}


def parse_relations(text: str) -> list[dict[str, str]]:
    """Список ``relations:`` из заголовка страницы: по словарю на связь."""
    lines = text.split("\n")
    if not lines or lines[0].strip() != "---":
        return []

    relations: list[dict[str, str]] = []
    inside = False
    for line in lines[1:]:
        if line.strip() == "---":
            break
        if not line.startswith((" ", "\t", "-")):
            inside = line.partition(":")[0].strip() == "relations"
            continue
        if not inside or not line.strip():
            continue
        item = line.strip()
        if item.startswith("-"):
            relations.append({})
            item = item[1:].strip()
        key, sep, value = item.partition(":")
        if sep and relations:
            # Примечание YAML — после пробела и решётки; в пути `#p12` пробела нет.
            relations[-1][key.strip()] = re.split(r"\s+#\s", value)[0].strip().strip("\"'")
    return relations


def _names(value: str) -> list[str]:
    """Список из поля заголовка: ``[a, "b"]`` или собранный из строк ``a, b``."""
    return [name for part in value.strip("[]").split(",") if (name := part.strip().strip("\"'"))]


def _tagged(tags: list[str], wanted: str) -> bool:
    """Тег связи покрывает и более узкие: ``system`` — это и ``system/ЭОМ``."""
    return any(tag == wanted or tag.startswith(f"{wanted}/") for tag in tags)


def _graph_findings(vault: Path, texts: dict[Path, str]) -> list[Finding]:
    """Связи с типом и страницы с общим именем — только у вики в режиме графа."""
    schema_file = vault / "wiki" / "SCHEMA.md"
    schema_text = next(
        (text for path, text in texts.items() if path.name.lower() == "schema.md"), ""
    )
    schema = relation_schema(schema_text)
    fields = {path: parse_frontmatter(text) for path, text in texts.items()}
    by_name = {_page_key(path.name): path for path in texts}
    findings: list[Finding] = []

    def found(path: Path, detail: str, severity: str = "error", kind: str = "relation") -> None:
        page = path.relative_to(vault).as_posix()
        findings.append(Finding(detail=detail, kind=kind, page=page, severity=severity))

    for path, text in texts.items():
        relations = parse_relations(text)
        if relations and schema is None:
            where = schema_file.relative_to(vault).as_posix()
            found(path, f"у страницы есть связи, а в {where} нет раздела «Связи»", "warning")
            continue
        for relation in relations:
            name = relation.get("rel", "")
            target = relation.get("to", "").strip("[]").split("|")[0].strip()
            label = f"{name or '(без имени)'} → {target or '(без страницы)'}"

            missing = [key for key in ("rel", "to", "source", "evidence") if not relation.get(key)]
            if missing:
                found(path, f"связь {label}: нет полей: {', '.join(missing)}")
            other = by_name.get(_page_key(target.split("/")[-1])) if target else None
            if target and other is None:
                found(path, f"связь {label}: такой страницы нет")
            if not name:
                continue
            ends = (schema or {}).get(name.upper())
            if ends is None:
                found(path, f"связь {label}: такой связи нет в схеме", "warning")
                continue
            if not _tagged(_names(fields[path].get("tags", "")), ends[0]):
                found(path, f"связь {label}: у страницы нет тега «{ends[0]}»", "warning")
            if other and not _tagged(_names(fields[other].get("tags", "")), ends[1]):
                found(path, f"связь {label}: у «{target}» нет тега «{ends[1]}»", "warning")

    if schema is None:
        return findings
    owners: dict[str, list[Path]] = {}
    for path in texts:
        if path.name.lower() in SERVICE_FILES:
            continue
        for name in {
            _page_key(path.name),
            *map(_page_key, _names(fields[path].get("aliases", ""))),
        }:
            owners.setdefault(name, []).append(path)
    for name, paths in owners.items():
        if len(paths) > 1:
            others = ", ".join(f"[[{path.stem}]]" for path in paths[1:])
            found(paths[0], f"имя «{name}» есть и у {others}", "info", "merge-candidate")
    return findings


def lint_wiki(conn: sqlite3.Connection | None, vault: Path) -> list[Finding]:
    """Все проверки за один обход. ``conn`` можно не давать — тогда
    проверка на устаревание пропускается (её единственный источник правды —
    индекс)."""
    vault = Path(vault)
    wiki = vault / "wiki"
    if not wiki.is_dir():
        return [
            Finding(
                detail="вики ещё не создана",
                kind="no-wiki",
                page="wiki",
                severity="error",
            )
        ]

    pages = [
        path
        for path in sorted(wiki.rglob("*.md"))
        if path.is_file() and "raw" not in path.relative_to(wiki).parts
    ]
    texts = {path: path.read_text(encoding="utf-8", errors="replace") for path in pages}
    known = {_page_key(path.name) for path in pages}

    findings: list[Finding] = []
    linked_to: set[str] = set()

    for path in pages:
        rel = path.relative_to(vault).as_posix()
        text = texts[path]
        fields = parse_frontmatter(text)
        kind = fields.get("type", "")

        # 1. Заголовок. Со служебных страниц полный заголовок не спрашивается.
        if kind not in SERVICE_TYPES and path.name.lower() not in SERVICE_FILES:
            if not fields:
                findings.append(
                    Finding(
                        detail="нет YAML-заголовка",
                        kind="frontmatter",
                        page=rel,
                        severity="error",
                    )
                )
            else:
                missing = [field for field in REQUIRED_FIELDS if not fields.get(field, "").strip()]
                if missing:
                    findings.append(
                        Finding(
                            detail=f"нет полей: {', '.join(missing)}",
                            kind="frontmatter",
                            page=rel,
                            severity="error",
                        )
                    )
                if kind and kind not in CONTENT_TYPES:
                    findings.append(
                        Finding(
                            detail=f"тип {kind!r} не из списка: {', '.join(CONTENT_TYPES)}",
                            kind="frontmatter",
                            page=rel,
                            severity="error",
                        )
                    )

        # 2. Ссылки.
        for target in WIKILINK.findall(_body(text)):
            key = _page_key(target.split("/")[-1])
            if key in known:
                linked_to.add(key)
            else:
                findings.append(
                    Finding(
                        detail=f"[[{target}]] — такой страницы нет",
                        kind="broken-link",
                        page=rel,
                        severity="error",
                    )
                )

        # 3. Противоречия. Не дефект вики — вопрос, ждущий решения инженера.
        for _ in CONTRADICTION.findall(text):
            if not RESOLVED.search(text):
                findings.append(
                    Finding(
                        detail="противоречие не закрыто: действующая редакция не названа",
                        kind="open-contradiction",
                        page=rel,
                        severity="info",
                    )
                )
                break

    # 4. Сироты. Служебные страницы не в счёт: на каталог и журнал не ссылаются.
    for path in pages:
        if path.name.lower() in SERVICE_FILES:
            continue
        if _page_key(path.name) in linked_to:
            continue
        findings.append(
            Finding(
                detail="на эту страницу никто не ссылается",
                kind="orphan",
                page=path.relative_to(vault).as_posix(),
                severity="warning",
            )
        )

    # 5. Устаревание: источник страницы переиздан после того, как её написали.
    if conn is not None:
        moved = {
            f"{entry['source_id']}/{entry['rel_path']}"
            for entry in stale_snapshots(conn, vault).changed
        }
        if moved:
            for path in pages:
                sources = parse_frontmatter(texts[path]).get("sources", "")
                behind = sorted(document for document in moved if document in sources)
                if behind:
                    findings.append(
                        Finding(
                            detail=f"источник переиздан: {', '.join(behind)}",
                            kind="stale",
                            page=path.relative_to(vault).as_posix(),
                            severity="warning",
                        )
                    )

    # 6. Режим графа: связи с типом и страницы с общим именем.
    findings.extend(_graph_findings(vault, texts))

    order = {"error": 0, "warning": 1, "info": 2}
    return sorted(findings, key=lambda finding: (order[finding.severity], finding.page))
