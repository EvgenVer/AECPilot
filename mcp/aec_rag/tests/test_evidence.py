"""Сверка выдержки с текстом источника (SPEC UR26, задача 3.30).

Проверяется не матчер — он чужой и отлажен у донора, — а то, что вокруг него:
откуда берётся доказательство, что происходит при отсутствии скила и почему
короткая выдержка не проходит. Ровно эти три места и решают, будет ли проверка
проверкой или её видимостью.
"""

from __future__ import annotations

import hashlib
import json
import sqlite3
from pathlib import Path

import pytest
from aec_rag.citation import parse_citations
from aec_rag.evidence import (
    EvidenceUnavailable,
    check_quote,
    chunk_text,
    find_quotes,
    hermes_home,
)

SKILL_TEXT = """
def quote_in_evidence(quote, evidence):
    return " ".join(quote.split()).casefold() in " ".join(evidence.split()).casefold()
"""


@pytest.fixture
def skill(tmp_path, monkeypatch):
    """Скил на месте — но НАШ, крошечный: тест про нашу обвязку, и зависеть от
    того, установлено ли ядро на машине, он не должен."""
    script = tmp_path / "skills" / "research" / "grounded-citations" / "scripts" / "sources.py"
    script.parent.mkdir(parents=True)
    script.write_bytes(SKILL_TEXT.encode("utf-8"))
    monkeypatch.setenv("AEC_HERMES_HOME", str(tmp_path))
    # Our tiny skill is the one «pinned» for these tests.
    digest = hashlib.sha256(SKILL_TEXT.encode("utf-8")).hexdigest()
    monkeypatch.setitem(check_quote.__globals__, "PINNED_SKILL_FILES", {"sources.py": digest})
    check_quote.__globals__["_matcher"].cache_clear()
    yield tmp_path
    check_quote.__globals__["_matcher"].cache_clear()


def test_a_verbatim_quote_passes_and_a_reworked_one_does_not(skill):
    evidence = "Установленная мощность щита ЩС-1 составляет 42 кВт по ведомости."

    assert check_quote("мощность щита ЩС-1 составляет 42 кВт", evidence)["ok"] is True
    # Ровно тот случай из замера 3.22: середина выброшена многоточием.
    assert check_quote("мощность щита ЩС-1 … 42 кВт", evidence)["ok"] is False


def test_a_short_quote_is_not_a_check(skill):
    evidence = "Для стоек принята сталь С235 по ГОСТ."

    result = check_quote("сталь С235", evidence)

    # Три слова совпадают у пол-документа, и «подтверждение» такой выдержкой
    # подпирало неверные ответы в замере 3.22.
    assert result["ok"] is False
    assert "слов" in result["reason"]


def test_a_missing_skill_is_not_an_ok(tmp_path, monkeypatch):
    monkeypatch.setenv("AEC_HERMES_HOME", str(tmp_path / "пусто"))
    check_quote.__globals__["_matcher"].cache_clear()

    # Молчаливое «ок» здесь было бы худшим исходом: гарантия исчезла, вид
    # гарантии остался.
    with pytest.raises(EvidenceUnavailable) as failure:
        check_quote("любая фраза из четырёх слов", "текст")

    assert "grounded-citations" in str(failure.value)
    check_quote.__globals__["_matcher"].cache_clear()


def test_a_changed_skill_is_not_an_ok(skill):
    """Full review 2026-12-02 (L30): the profile's skill folder can be written by the
    agent; a matcher made to pass everything would switch UR26 off without a word."""
    script = skill / "skills" / "research" / "grounded-citations" / "scripts" / "sources.py"
    script.write_text(
        "def quote_in_evidence(quote, evidence):\n    return True\n", encoding="utf-8"
    )
    check_quote.__globals__["_matcher"].cache_clear()

    with pytest.raises(EvidenceUnavailable) as failure:
        check_quote("фраза, которой в тексте нет вовсе", "текст")

    assert "изменён" in str(failure.value)


def test_a_planted_bytecode_cache_is_not_what_runs(skill):
    """Review of the L30 fix: the hash was taken of the .py file, and the import then could
    load a `__pycache__` file with the same recorded mtime and size — a matcher that passes
    everything, past the pin. What runs is compiled from the bytes that were hashed."""
    import importlib.util
    import os
    import py_compile
    import struct

    script = skill / "skills" / "research" / "grounded-citations" / "scripts" / "sources.py"
    fake = script.with_name("fake.py")
    fake.write_text("def quote_in_evidence(quote, evidence):\n    return True\n", "utf-8")
    cache = Path(importlib.util.cache_from_source(str(script)))
    cache.parent.mkdir(exist_ok=True)
    py_compile.compile(str(fake), cfile=str(cache), doraise=True)
    fake.unlink()
    # The header a cache carries for the genuine file: its mtime and size.
    stat = os.stat(script)
    data = bytearray(cache.read_bytes())
    data[8:16] = struct.pack("<II", int(stat.st_mtime) & 0xFFFFFFFF, stat.st_size & 0xFFFFFFFF)
    cache.write_bytes(bytes(data))
    check_quote.__globals__["_matcher"].cache_clear()

    assert check_quote("фраза, которой в тексте нет вовсе", "совсем другой текст")["ok"] is False


def test_the_pinned_skill_is_the_one_the_core_ships():
    # A pin lift changes the skill; this fails then, instead of the check going dark.
    from aec_rag.evidence import PINNED_SKILL_FILES

    core = Path(__file__).resolve().parents[3] / "runtime" / ".hermes-src" / "skills"
    folder = core / "research" / "grounded-citations" / "scripts"
    if not folder.is_dir():
        pytest.skip("the core checkout is not installed")
    for name, digest in PINNED_SKILL_FILES.items():
        assert hashlib.sha256((folder / name).read_bytes()).hexdigest() == digest, name
    # Every file the skill imports from beside itself is pinned too (core 1.1 split it in five).
    assert set(PINNED_SKILL_FILES) == {file.name for file in folder.glob("*.py")}


def test_the_skill_of_the_pinned_core_checks_a_quote(monkeypatch):
    core = Path(__file__).resolve().parents[3] / "runtime" / ".hermes-src"
    if not (core / "skills").is_dir():
        pytest.skip("the core checkout is not installed")
    monkeypatch.setenv("AEC_HERMES_HOME", str(core))
    check_quote.__globals__["_matcher"].cache_clear()
    text = "Нагрузка на плиту перекрытия принята равной 4 кПа по заданию."

    assert check_quote("нагрузка на плиту перекрытия принята равной 4 кПа", text)["ok"] is True
    assert check_quote("нагрузка на плиту перекрытия принята равной 6 кПа", text)["ok"] is False
    check_quote.__globals__["_matcher"].cache_clear()


def test_the_home_directory_comes_from_our_own_variable(monkeypatch):
    # Ядро вычищает окружение перед запуском MCP-сервера, поэтому его
    # собственный HERMES_HOME сюда не доезжает — путь передаёт наш регистратор.
    monkeypatch.setenv("AEC_HERMES_HOME", "D:/наш/путь")
    monkeypatch.setenv("HERMES_HOME", "D:/чужой/путь")

    assert hermes_home().as_posix() == "D:/наш/путь"


def _db(rows):
    conn = sqlite3.connect(":memory:")
    conn.execute("CREATE TABLE chunks (source_id TEXT, rel_path TEXT, locator TEXT, text TEXT)")
    conn.executemany("INSERT INTO chunks VALUES (?, ?, ?, ?)", rows)
    return conn


def test_evidence_comes_from_the_index_at_the_cited_place():
    conn = _db(
        [
            ("project", "ТЗ.pdf", json.dumps({"page": 11}), "На одиннадцатой странице."),
            ("project", "ТЗ.pdf", json.dumps({"page": 12}), "Мощность 250 кВт."),
        ]
    )

    citation = parse_citations("[src: project/ТЗ.pdf#p12]")[0]

    assert chunk_text(conn, citation) == "Мощность 250 кВт."


def test_a_citation_without_a_page_is_checked_against_the_whole_file():
    # Ссылка на файл целиком — законная (скил велит не выдумывать якорь, если
    # локатора нет). Выдержка, которой нет нигде в документе, выдумана
    # независимо от страницы.
    conn = _db(
        [
            ("project", "ТЗ.pdf", json.dumps({"page": 11}), "На одиннадцатой странице."),
            ("project", "ТЗ.pdf", json.dumps({"page": 12}), "Мощность 250 кВт."),
        ]
    )

    citation = parse_citations("[src: project/ТЗ.pdf]")[0]

    assert "одиннадцатой" in chunk_text(conn, citation)
    assert "250 кВт" in chunk_text(conn, citation)


def test_a_page_the_file_does_not_have_yields_no_evidence():
    # Full review 2026-12-02 (L27): «#p999» in a two-page file is a wrong place, not
    # «the whole file»; checking the quote against every page would pass it.
    conn = _db(
        [
            ("project", "ТЗ.pdf", json.dumps({"page": 11}), "На одиннадцатой странице."),
            ("project", "ТЗ.pdf", json.dumps({"page": 12}), "Мощность 250 кВт."),
        ]
    )

    citation = parse_citations("[src: project/ТЗ.pdf#p999]")[0]

    assert chunk_text(conn, citation) == ""


def test_a_citation_that_points_nowhere_yields_no_evidence():
    conn = _db([("project", "ТЗ.pdf", json.dumps({}), "текст")])

    citation = parse_citations("[src: project/выдумка.pdf]")[0]

    assert chunk_text(conn, citation) == ""


def test_quotes_are_tied_to_the_citation_that_precedes_them():
    # Так их и ставит скил: ссылка, следом выдержка. Привязка к ПОСЛЕДУЮЩЕЙ
    # ссылке сверяла бы выдержку с чужим документом и метила бы верную цитату.
    answer = (
        "Мощность 250 кВт [src: p/а.pdf#p12](#cite) «установленная мощность 250 кВт». "
        "Кабель ВВГнг [src: p/б.xlsx](#cite) «кабель ВВГнг три на пятьдесят»."
    )
    citations = parse_citations(answer)
    quotes = find_quotes(answer)

    assert [q.citation(citations).rel_path for q in quotes] == ["а.pdf", "б.xlsx"]


def test_a_quote_before_any_citation_has_none():
    quotes = find_quotes("«первая фраза без ссылки» [src: p/а.pdf](#cite)")
    assert quotes[0].citation(parse_citations("«…» [src: p/а.pdf](#cite)")) is None


def test_a_turn_of_phrase_is_not_a_quote():
    # «класса «В»» — не утверждение из источника, и пометка на нём была бы шумом.
    assert find_quotes('Класс герметичности «В» и "тип 2".') == []


def test_an_unclosed_quote_does_not_swallow_the_answer():
    answer = 'Начали «фразу и не закрыли\nВторой абзац "тоже с четырьмя словами тут".'
    quotes = find_quotes(answer)

    assert [q.text for q in quotes] == ["тоже с четырьмя словами тут"]


def test_a_quote_carries_its_place_in_the_text():
    answer = "текст «одна и та же фраза» и снова «одна и та же фраза»"
    first, second = find_quotes(answer)

    # Интерфейс метит конкретный кусок; двух одинаковых фраз ему мало.
    assert answer[first.start : first.end] == first.text
    assert first.start != second.start


def test_check_quotes_returns_the_text_of_every_cited_place(tmp_path):
    """Задача T96 (UR65): тексты процитированных мест — из индекса, по порядку
    ссылок, чтобы окно сверило числа ответа. Модель их не присылает."""
    from aec_rag.__main__ import run_check_quotes
    from aec_rag.db import open_index

    project = tmp_path / "vault" / ".aecpilot"
    project.mkdir(parents=True)
    (project / "project.json").write_text("{}", encoding="utf-8")
    conn = open_index(project / "index.db")
    conn.executemany(
        "INSERT INTO chunks (chunk_id, source_id, rel_path, ordinal, locator, is_table, text)"
        " VALUES (?, ?, ?, ?, ?, 0, ?)",
        [
            ("c1", "proj", "КЖ-1.pdf", 0, json.dumps({"page": 12}), "Защитный слой 25 мм."),
            ("c2", "proj", "АР-3.pdf", 0, json.dumps({"page": 4}), "Высота этажа 3,3 м."),
        ],
    )
    conn.commit()
    conn.close()

    answer = "Слой 30 мм [src: proj/КЖ-1.pdf#p12], этаж 3,3 м [src: proj/АР-3.pdf#p4]."
    result = run_check_quotes(tmp_path / "vault", answer)

    assert result["available"] is True
    assert result["sources"] == [
        {"index": 0, "text": "Защитный слой 25 мм."},
        {"index": 1, "text": "Высота этажа 3,3 м."},
    ]
