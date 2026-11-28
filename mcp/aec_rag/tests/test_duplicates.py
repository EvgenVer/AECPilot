"""Одинаковые и почти одинаковые документы (задача T97, SPEC UR66).

Набор из проверки задачи: документ, его копия под другим именем, его редакция
(один раздел переписан), чужой документ того же раздела проекта и чужой
документ по тому же шаблону.
"""

from __future__ import annotations

import json
import random

import pytest
from aec_rag.__main__ import run_duplicates
from aec_rag.db import open_index
from aec_rag.duplicates import find_duplicates

WORDS = (
    "бетон арматура плита стена колонна балка фундамент перекрытие лестница кровля "
    "утеплитель гидроизоляция нагрузка пролёт отметка ось узел сечение шаг класс "
    "защитный слой анкеровка стык сварка монтаж опалубка прочность морозостойкость "
    "водонепроницаемость марка проект раздел лист ведомость спецификация чертёж"
).split()


def _text(seed: int, words: int = 1200) -> str:
    rng = random.Random(seed)
    return " ".join(rng.choice(WORDS) for _ in range(words))


def _paragraphs(text: str, size: int = 200) -> list[str]:
    words = text.split()
    return [" ".join(words[i : i + size]) for i in range(0, len(words), size)]


def _index(tmp_path, documents: dict[str, str]):
    project = tmp_path / "vault" / ".aecpilot"
    project.mkdir(parents=True)
    (project / "project.json").write_text("{}", encoding="utf-8")
    conn = open_index(project / "index.db")
    rows = []
    for rel_path, text in documents.items():
        for ordinal, chunk in enumerate(_paragraphs(text)):
            rows.append((f"{rel_path}:{ordinal}", "src", rel_path, ordinal, chunk))
    conn.executemany(
        "INSERT INTO chunks (chunk_id, source_id, rel_path, ordinal, locator, is_table, text)"
        " VALUES (?, ?, ?, ?, ?, 0, ?)",
        [(c, s, r, o, json.dumps({}), t) for c, s, r, o, t in rows],
    )
    conn.commit()
    return conn


@pytest.fixture
def documents():
    original = _text(1)
    paragraphs = _paragraphs(original)
    # Редакция: один раздел из шести переписан, в остальных — пара правок.
    revised = list(paragraphs)
    revised[2] = _text(99, 200)
    revised[4] = revised[4].replace("бетон", "бетон B30", 3)
    return {
        "КЖ/Пояснительная записка.docx": original,
        "КЖ/Пояснительная записка (копия).pdf": original.upper(),
        "КЖ/ПЗ ред.2.docx": " ".join(revised),
        "АР/Ведомость отделки.xlsx": _text(2),
        "АР/Ведомость отделки этаж 2.xlsx": _text(3),
        "Титул.pdf": "Утверждаю",
    }


def test_a_copy_and_a_revision_are_found_and_a_stranger_is_not(tmp_path, documents):
    conn = _index(tmp_path, documents)

    report = find_duplicates(conn)

    assert report["files_checked"] == 5  # короткий титул не сравнивается
    groups = {
        group["kind"]: [file["rel_path"] for file in group["files"]] for group in report["groups"]
    }
    # Копия в другом формате — тот же текст: регистр не в счёт.
    assert len(report["groups"]) == 1
    assert sorted(groups["similar"]) == sorted(
        [
            "КЖ/Пояснительная записка.docx",
            "КЖ/Пояснительная записка (копия).pdf",
            "КЖ/ПЗ ред.2.docx",
        ]
    )
    flat = [file["rel_path"] for group in report["groups"] for file in group["files"]]
    assert "АР/Ведомость отделки.xlsx" not in flat
    assert "АР/Ведомость отделки этаж 2.xlsx" not in flat


def test_identical_documents_form_a_group_of_their_own(tmp_path, documents):
    del documents["КЖ/ПЗ ред.2.docx"]
    conn = _index(tmp_path, documents)

    [group] = find_duplicates(conn)["groups"]

    assert group["kind"] == "same"
    assert [file["similarity"] for file in group["files"]] == [1.0, 1.0]


def test_the_revision_is_similar_but_not_the_same(tmp_path, documents):
    conn = _index(tmp_path, documents)

    [group] = find_duplicates(conn)["groups"]
    first, *others = group["files"]

    # Первым стоит «ПЗ ред.2» (путь меньше), копия и оригинал — его редакция.
    assert first["rel_path"] == "КЖ/ПЗ ред.2.docx"
    assert group["kind"] == "similar"
    assert all(0.6 <= file["similarity"] < 1.0 for file in others)


def test_nothing_is_deleted_or_excluded(tmp_path, documents):
    conn = _index(tmp_path, documents)
    before = conn.execute("SELECT COUNT(*) FROM chunks").fetchone()[0]
    conn.close()

    report = run_duplicates(tmp_path / "vault")

    assert report["groups"]
    conn = open_index(tmp_path / "vault" / ".aecpilot" / "index.db")
    assert conn.execute("SELECT COUNT(*) FROM chunks").fetchone()[0] == before


def test_a_project_without_an_index_has_no_duplicates(tmp_path):
    project = tmp_path / "vault" / ".aecpilot"
    project.mkdir(parents=True)
    (project / "project.json").write_text("{}", encoding="utf-8")

    assert run_duplicates(tmp_path / "vault") == {"files_checked": 0, "groups": []}
