"""Level-1 vectors in index.db (task T93, decision 0026) and the one-time move
of an index of the previous format.

Every test works on a temporary project of its own (``tmp_path``); nothing here
calls a model — the embeddings are the word-hash stub of ``rag_stubs``.
"""

from __future__ import annotations

import json

import numpy as np
import pytest
from aec_rag.chunk import Chunk
from aec_rag.db import open_index as open_db
from aec_rag.index_format import INDEX_FORMAT, read_format, upgrade
from aec_rag.ingest import ingest
from aec_rag.lightrag_bridge import IndexedChunk, insert_document
from aec_rag.rag_index import RagSettings, index_dir, open_index, workspace_of
from aec_rag.server import search_chunks
from aec_rag.store import store_chunks
from aec_rag.vectors import count, missing, nearest
from rag_stubs import DIM, add_scanned, fake_parser, forbidden_llm, make_project, word_embedding


class CountingEmbedding:
    """The stub embedding, counting how many texts it was asked for."""

    def __init__(self) -> None:
        self.inner = word_embedding()
        self.embedding_dim = DIM
        self.texts = 0

    async def __call__(self, texts, **kwargs):
        self.texts += len(texts)
        return await self.inner(texts, **kwargs)


@pytest.fixture
def project(tmp_path):
    project_json, source = make_project(tmp_path)
    conn = open_db(project_json.parent / "index.db")
    yield project_json, source, conn
    conn.close()


def roots(source):
    return {"tasks": str(source)}


@pytest.mark.anyio
async def test_level_one_finds_by_vectors_in_index_db_without_lightrag(project):
    project_json, source, conn = project
    add_scanned(project_json, source, "ЭОМ.pdf", "Трансформатор ТМГ-1000\nЩит ЩС-1 питается")
    add_scanned(project_json, source, "ОВ.pdf", "Тепловая нагрузка калорифера")
    embed = word_embedding()

    report = await ingest(conn, embed, roots(source), parser=fake_parser)

    assert report.files_ingested == 2
    assert count(conn) == 3 == conn.execute("SELECT count(*) FROM chunks").fetchone()[0]
    hits = await search_chunks(conn, embed, "калорифера нагрузка", top_k=3)
    assert hits[0]["rel_path"] == "ОВ.pdf"
    assert hits[0]["match"] in ("vector", "both")
    assert hits[0]["score"] is not None and hits[0]["score"] > 0.5
    # Nothing of level 1 went to LightRAG: no vector file was ever written.
    assert not list(index_dir(project_json.parent.parent).glob("*/vdb_chunks.json"))


@pytest.mark.anyio
async def test_a_vector_leaves_with_its_chunk(project):
    project_json, source, conn = project
    add_scanned(project_json, source, "ЭОМ.pdf", "Мощность 250 кВт\nЩит ЩС-1")
    embed = word_embedding()
    await ingest(conn, embed, roots(source), parser=fake_parser)

    add_scanned(project_json, source, "ЭОМ.pdf", "Мощность 300 кВт")
    await ingest(conn, embed, roots(source), parser=fake_parser)
    assert count(conn) == 1
    assert missing(conn) == []

    conn.execute("UPDATE files SET status = 'deleted'")
    conn.commit()
    await ingest(conn, embed, roots(source), parser=fake_parser)
    assert count(conn) == 0
    assert nearest(conn, (await embed(["Мощность"]))[0], 5) == []


@pytest.mark.anyio
async def test_an_unchanged_file_does_not_pay_for_its_vectors_twice(project):
    project_json, source, conn = project
    add_scanned(project_json, source, "ЭОМ.pdf", "Мощность 250 кВт\nЩит ЩС-1")
    embed = CountingEmbedding()
    await ingest(conn, embed, roots(source), parser=fake_parser)
    assert embed.texts == 2

    await ingest(conn, embed, roots(source), mode="full", parser=fake_parser)

    assert embed.texts == 2
    assert count(conn) == 2


@pytest.mark.anyio
async def test_a_changed_graph_document_leaves_the_graph(project, monkeypatch):
    import aec_rag.ingest as ingest_module

    project_json, source, conn = project
    add_scanned(project_json, source, "ЭОМ.pdf", "Мощность 250 кВт")
    add_scanned(project_json, source, "ОВ.pdf", "Нагрузка 40 кВт")
    embed = word_embedding()
    await ingest(conn, embed, roots(source), parser=fake_parser)
    sha = conn.execute("SELECT sha256 FROM files WHERE rel_path = 'ЭОМ.pdf'").fetchone()[0]
    conn.execute("INSERT INTO graph_documents VALUES ('tasks', 'ЭОМ.pdf', ?, 1, 'now')", (sha,))
    conn.commit()

    deleted: list[str] = []

    async def remember(_rag, doc_id):
        deleted.append(doc_id)
        return True

    async def graph():
        return "граф"

    monkeypatch.setattr(ingest_module, "delete_document", remember)
    add_scanned(project_json, source, "ЭОМ.pdf", "Мощность 300 кВт")
    await ingest(conn, embed, roots(source), mode="full", parser=fake_parser, graph=graph)

    assert deleted == [ingest_module.document_id("tasks", "ЭОМ.pdf")]


async def _index_of_version_0_1(project_json, source, conn):
    """What 0.1 left on disk: chunks in index.db, their vectors in LightRAG."""
    vault = project_json.parent.parent
    settings = RagSettings(embedding_model="stub", embedding_dim=DIM)
    rag = await open_index(vault, settings, embedding_func=word_embedding(), llm_func=forbidden_llm)
    for rel_path, texts in (
        ("ЭОМ.pdf", ["Мощность 250 кВт", "Щит ЩС-1"]),
        ("ОВ.pdf", ["Нагрузка"]),
    ):
        ids = store_chunks(conn, "tasks", rel_path, "sha", [Chunk(text=t) for t in texts])
        await insert_document(
            rag,
            source_id="tasks",
            rel_path=rel_path,
            chunks=[IndexedChunk(chunk_id=i, text=t) for i, t in zip(ids, texts, strict=True)],
            build_graph=False,
        )
    await rag.finalize_storages()
    workspace = index_dir(vault) / workspace_of(vault)
    assert (workspace / "vdb_chunks.json").is_file()
    return vault, workspace


@pytest.mark.anyio
async def test_an_old_index_moves_without_a_single_embedding_and_keeps_a_foreign_file(project):
    project_json, source, conn = project
    vault, workspace = await _index_of_version_0_1(project_json, source, conn)
    foreign = workspace / "заметки.txt"
    foreign.write_text("чужое", encoding="utf-8")
    beside = vault / ".aecpilot" / "мой-файл.md"
    beside.write_text("тоже чужое", encoding="utf-8")
    assert read_format(project_json) == 1
    embed = CountingEmbedding()
    stored = json.loads((workspace / "vdb_chunks.json").read_text(encoding="utf-8"))

    moved = await upgrade(conn, vault, embed)

    assert moved == {"upgraded": True, "carried": 3, "embedded": 0, "lightrag_retired": True}
    assert embed.texts == 0
    assert read_format(project_json) == INDEX_FORMAT
    assert count(conn) == 3 and missing(conn) == []
    # One for one: the vector of a chunk is the one LightRAG had for it.
    rowid = conn.execute("SELECT id FROM chunks WHERE text = 'Нагрузка'").fetchone()[0]
    old = np.frombuffer(__import__("base64").b64decode(stored["matrix"]), dtype=np.float32)
    old = old.reshape(-1, DIM)
    position = next(i for i, record in enumerate(stored["data"]) if record["content"] == "Нагрузка")
    assert nearest(conn, old[position], 1)[0][0] == rowid
    assert not (workspace / "vdb_chunks.json").exists()
    assert foreign.read_text(encoding="utf-8") == "чужое"
    assert beside.read_text(encoding="utf-8") == "тоже чужое"
    assert (await upgrade(conn, vault, embed)) == {"upgraded": False}


@pytest.mark.anyio
async def test_vectors_that_cannot_be_carried_are_embedded_again_with_progress(project):
    project_json, source, conn = project
    vault, workspace = await _index_of_version_0_1(project_json, source, conn)
    (workspace / "vdb_chunks.json").unlink()
    embed = CountingEmbedding()
    seen: list[tuple[int, int]] = []

    moved = await upgrade(conn, vault, embed, on_progress=lambda d, t: seen.append((d, t)))

    assert moved["embedded"] == 3 and moved["carried"] == 0
    assert embed.texts == 3
    assert seen[-1] == (3, 3)
    assert read_format(project_json) == INDEX_FORMAT


@pytest.mark.anyio
async def test_a_search_carries_over_but_leaves_the_rest_to_the_next_ingest(project):
    project_json, source, conn = project
    vault, workspace = await _index_of_version_0_1(project_json, source, conn)
    (workspace / "vdb_chunks.json").unlink()
    embed = CountingEmbedding()

    moved = await upgrade(conn, vault, embed, embed_missing=False)

    assert moved == {"upgraded": False, "carried": 0, "missing": 3}
    assert embed.texts == 0
    assert read_format(project_json) == 1


@pytest.mark.anyio
async def test_a_stopped_move_is_resumed_and_only_then_marked(project):
    project_json, source, conn = project
    vault, workspace = await _index_of_version_0_1(project_json, source, conn)
    (workspace / "vdb_chunks.json").unlink()

    moved = await upgrade(conn, vault, word_embedding(), should_stop=lambda: True)

    assert moved["stopped"] is True
    assert read_format(project_json) == 1
    assert (await upgrade(conn, vault, word_embedding()))["upgraded"] is True
    assert read_format(project_json) == INDEX_FORMAT


@pytest.mark.anyio
async def test_a_graph_keeps_lightrag_files_until_their_own_move(project):
    project_json, source, conn = project
    vault, workspace = await _index_of_version_0_1(project_json, source, conn)
    conn.execute("INSERT INTO graph_documents VALUES ('tasks', 'ЭОМ.pdf', 'sha', 2, 'now')")
    conn.commit()

    moved = await upgrade(conn, vault, word_embedding())

    assert moved["lightrag_retired"] is False
    assert (workspace / "vdb_chunks.json").is_file()
    assert read_format(project_json) == INDEX_FORMAT


@pytest.mark.anyio
async def test_a_rebuild_for_another_model_forgets_the_vectors(project):
    from aec_rag.rag_index import drop_index
    from aec_rag.vectors import vector_dim

    project_json, source, conn = project
    add_scanned(project_json, source, "ЭОМ.pdf", "Мощность 250 кВт")
    await ingest(conn, word_embedding(), roots(source), parser=fake_parser)
    assert count(conn) == 1

    drop_index(project_json.parent.parent)

    assert vector_dim(conn) is None and count(conn) == 0
    assert read_format(project_json) == INDEX_FORMAT
