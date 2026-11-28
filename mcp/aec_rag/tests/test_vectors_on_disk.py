"""Level-1 vectors in index.db (task T93, decision 0026) and the one-time move
of an index of the previous format.

Every test works on a temporary project of its own (``tmp_path``); nothing here
calls a model — the embeddings are the word-hash stub of ``rag_stubs``.
"""

from __future__ import annotations

import base64
import json

import numpy as np
import pytest
from aec_rag.chunk import Chunk
from aec_rag.db import open_index as open_db
from aec_rag.index_format import INDEX_FORMAT, read_format, upgrade
from aec_rag.ingest import ingest
from aec_rag.lightrag_bridge import IndexedChunk, insert_document
from aec_rag.rag_index import RagSettings, drop_index, index_dir, open_index, workspace_of
from aec_rag.server import search_chunks
from aec_rag.store import store_chunks, store_page_chunks
from aec_rag.vectors import MAX_K, VectorWidthError, count, missing, nearest, vector_dim
from rag_stubs import (
    DIM,
    add_scanned,
    fake_parser,
    forbidden_llm,
    legacy_lightrag,
    make_project,
    word_embedding,
)


class CountingEmbedding:
    """The stub embedding, counting how many texts it was asked for."""

    def __init__(self, refuse: bool = False) -> None:
        self.inner = word_embedding()
        self.embedding_dim = DIM
        self.texts = 0
        self.refuse = refuse

    async def __call__(self, texts, **kwargs):
        if self.refuse:
            raise RuntimeError("провайдер отказал")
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


# ───────────────────────────── Уровень 1 на index.db ─────────────────────────────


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
async def test_excluding_a_file_and_replacing_a_page_take_their_vectors(project):
    from aec_rag.project_scope import forget_files

    project_json, source, conn = project
    add_scanned(project_json, source, "ЭОМ.pdf", "Мощность 250 кВт\nЩит ЩС-1")
    add_scanned(project_json, source, "ОВ.pdf", "Нагрузка 40 кВт")
    embed = word_embedding()
    await ingest(conn, embed, roots(source), parser=fake_parser)
    assert count(conn) == 3

    # A recognised page stored again (a run stopped before it was marked done).
    store_page_chunks(
        conn, "tasks", "ОВ.pdf", 7, [Chunk(text="Скан страницы", locator={"page": 7})]
    )
    store_page_chunks(conn, "tasks", "ОВ.pdf", 7, [Chunk(text="Скан заново", locator={"page": 7})])
    assert count(conn) == 3  # the page chunks have no vector until embedded

    forget_files(conn, ["ЭОМ.pdf"], "tasks")

    rows = {row[0] for row in conn.execute("SELECT id FROM chunks")}
    vectored = {row[0] for row in conn.execute("SELECT rowid FROM chunk_vectors")}
    assert vectored <= rows
    assert count(conn) == 1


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
async def test_a_big_top_k_and_another_model_are_said_not_crashed(project):
    project_json, source, conn = project
    add_scanned(project_json, source, "ЭОМ.pdf", "Мощность 250 кВт")
    embed = word_embedding()
    await ingest(conn, embed, roots(source), parser=fake_parser)

    hits = await search_chunks(conn, embed, "Мощность", top_k=MAX_K)  # fetch 2 × 4096
    assert [hit["rel_path"] for hit in hits] == ["ЭОМ.pdf"]
    with pytest.raises(VectorWidthError, match="модель эмбеддингов сменилась"):
        nearest(conn, np.ones(DIM + 1, dtype=np.float32), 5)


# ───────────────────────────── Граф при переиндексации ─────────────────────────────


class Graph:
    """A graph opener that counts how often it was opened and what it deleted."""

    def __init__(self, fail: bool = False) -> None:
        self.opened = 0
        self.fail = fail

    async def __call__(self):
        self.opened += 1
        if self.fail:
            raise RuntimeError("граф не открылся")
        return "граф"


@pytest.mark.anyio
async def test_only_a_changed_graph_document_opens_the_graph(project, monkeypatch):
    import aec_rag.ingest as ingest_module

    project_json, source, conn = project
    add_scanned(project_json, source, "ЭОМ.pdf", "Мощность 250 кВт")
    add_scanned(project_json, source, "ОВ.pdf", "Нагрузка 40 кВт")
    embed = word_embedding()
    graph = Graph()
    await ingest(conn, embed, roots(source), parser=fake_parser, graph=graph)
    sha = conn.execute("SELECT sha256 FROM files WHERE rel_path = 'ЭОМ.pdf'").fetchone()[0]
    conn.execute("INSERT INTO graph_documents VALUES ('tasks', 'ЭОМ.pdf', ?, 1, 'now')", (sha,))
    conn.commit()
    deleted: list[str] = []

    async def remember(_rag, doc_id):
        deleted.append(doc_id)
        return True

    monkeypatch.setattr(ingest_module, "delete_document", remember)
    # Unchanged graph document and a file outside the graph: the graph stays closed.
    await ingest(conn, embed, roots(source), mode="full", parser=fake_parser, graph=graph)
    assert graph.opened == 0

    add_scanned(project_json, source, "ЭОМ.pdf", "Мощность 300 кВт")
    await ingest(conn, embed, roots(source), parser=fake_parser, graph=graph)

    assert graph.opened == 1
    assert deleted == [ingest_module.document_id("tasks", "ЭОМ.pdf")]


@pytest.mark.anyio
async def test_a_graph_that_fails_costs_the_file_its_graph_not_its_search(project):
    project_json, source, conn = project
    add_scanned(project_json, source, "ЭОМ.pdf", "Мощность 250 кВт")
    embed = word_embedding()
    await ingest(conn, embed, roots(source), parser=fake_parser)
    conn.execute("INSERT INTO graph_documents VALUES ('tasks', 'ЭОМ.pdf', 'old', 1, 'now')")
    conn.commit()
    add_scanned(project_json, source, "ЭОМ.pdf", "Мощность 300 кВт")

    report = await ingest(conn, embed, roots(source), parser=fake_parser, graph=Graph(fail=True))

    assert report.files_ingested == 1 and count(conn) == 1
    stages = conn.execute("SELECT stage FROM file_errors WHERE rel_path = 'ЭОМ.pdf'").fetchall()
    assert stages == [("graph",)]


# ───────────────────────────── Пропущенные векторы ─────────────────────────────


@pytest.mark.anyio
async def test_a_file_left_without_vectors_is_completed_by_the_next_run(project):
    """Review of T93: a process ended between a file's rows and its vectors left
    the file consumed and findable only by exact words, for good."""
    project_json, source, conn = project
    add_scanned(project_json, source, "ЭОМ.pdf", "Мощность 250 кВт\nЩит ЩС-1")
    add_scanned(project_json, source, "ОВ.pdf", "Нагрузка 40 кВт")
    await ingest(conn, word_embedding(), roots(source), parser=fake_parser)
    conn.execute("DELETE FROM chunk_vectors")  # what a killed process leaves
    conn.commit()
    embed = CountingEmbedding()
    seen = []

    report = await ingest(conn, embed, roots(source), parser=fake_parser, on_progress=seen.append)

    assert report.files_total == 0  # nothing changed on disk…
    assert embed.texts == 3 and missing(conn) == []  # …and still every vector is back
    assert [(p.phase, p.done, p.total) for p in seen if p.phase == "vectors"][-1] == (
        "vectors",
        3,
        3,
    )


@pytest.mark.anyio
async def test_a_stopped_rebuild_is_finished_by_the_next_run(project):
    project_json, source, conn = project
    for name in ("а.pdf", "б.pdf", "в.pdf"):
        add_scanned(project_json, source, name, f"Текст {name}")
    await ingest(conn, word_embedding(), roots(source), parser=fake_parser)

    drop_index(project_json.parent.parent)
    # The rebuild's vectors are computed at the start of the run; it is stopped
    # there, before the first batch.
    asked = iter([False, True])
    report = await ingest(
        conn,
        word_embedding(),
        roots(source),
        mode="full",
        parser=fake_parser,
        should_stop=lambda: next(asked, True),
    )
    assert report.stopped is True
    assert len(missing(conn)) == 3

    await ingest(conn, word_embedding(), roots(source), parser=fake_parser)

    assert missing(conn) == [] and count(conn) == 3


@pytest.mark.anyio
async def test_a_provider_refusing_the_gap_does_not_stop_the_files(project):
    project_json, source, conn = project
    add_scanned(project_json, source, "ЭОМ.pdf", "Мощность 250 кВт")
    await ingest(conn, word_embedding(), roots(source), parser=fake_parser)
    conn.execute("DELETE FROM chunk_vectors")
    conn.commit()
    add_scanned(project_json, source, "ОВ.pdf", "Нагрузка 40 кВт")

    report = await ingest(conn, CountingEmbedding(refuse=True), roots(source), parser=fake_parser)

    assert report.files_total == 1  # the new file was still tried
    assert report.errors and report.errors[0]["rel_path"] == ""


@pytest.mark.anyio
async def test_a_rebuild_for_another_model_forgets_the_vectors(project):
    project_json, source, conn = project
    add_scanned(project_json, source, "ЭОМ.pdf", "Мощность 250 кВт")
    await ingest(conn, word_embedding(), roots(source), parser=fake_parser)
    assert count(conn) == 1

    drop_index(project_json.parent.parent)

    assert vector_dim(conn) is None and count(conn) == 0
    assert read_format(project_json) == INDEX_FORMAT


# ───────────────────────────── Перевод индекса 0.1 ─────────────────────────────


FILES = (("ЭОМ.pdf", ["Мощность 250 кВт", "Щит ЩС-1"]), ("ОВ.pdf", ["Нагрузка"]))


async def _index_of_version_0_1(project_json, source, conn, files=FILES, dim=DIM):
    """What 0.1 left on disk: chunks of consumed files in index.db, their vectors
    in LightRAG (written the way 0.1 wrote them, `build_graph=False`)."""
    vault = project_json.parent.parent
    # LightRAG's own file storages: what 0.1 opened (T94 replaced them).
    rag = await legacy_lightrag(vault)
    for rel_path, texts in files:
        add_scanned(project_json, source, rel_path, "\n".join(texts))
        sha = conn.execute("SELECT sha256 FROM files WHERE rel_path = ?", (rel_path,)).fetchone()[0]
        ids = store_chunks(conn, "tasks", rel_path, sha, [Chunk(text=t) for t in texts])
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


def test_a_project_without_chunks_is_marked_current_at_once(project):
    project_json, _source, conn = project

    assert upgrade(conn, project_json.parent.parent, DIM)["upgraded"] is True
    assert read_format(project_json) == INDEX_FORMAT


@pytest.mark.anyio
async def test_an_old_index_moves_without_a_model_and_keeps_foreign_files(project):
    project_json, source, conn = project
    vault, workspace = await _index_of_version_0_1(project_json, source, conn)
    foreign = workspace / "заметки.txt"
    foreign.write_text("чужое", encoding="utf-8")
    beside = vault / ".aecpilot" / "мой-файл.md"
    beside.write_text("тоже чужое", encoding="utf-8")
    assert read_format(project_json) == 1
    stored = json.loads((workspace / "vdb_chunks.json").read_text(encoding="utf-8"))

    moved = upgrade(conn, vault, DIM)

    assert moved["upgraded"] is True and moved["carried"] == 3
    # T94: no graph document, so nothing of LightRAG's is carried — its files go.
    assert moved["graph"]["documents"] == 0 and moved["files_retired"] > 0
    assert read_format(project_json) == INDEX_FORMAT
    assert count(conn) == 3 and missing(conn) == []
    # One for one: the vector of a chunk is the one LightRAG had for it.
    rowid = conn.execute("SELECT id FROM chunks WHERE text = 'Нагрузка'").fetchone()[0]
    old = np.frombuffer(base64.b64decode(stored["matrix"]), dtype=np.float32).reshape(-1, DIM)
    position = next(i for i, r in enumerate(stored["data"]) if r["content"] == "Нагрузка")
    assert nearest(conn, old[position], 1)[0][0] == rowid
    assert not (workspace / "vdb_chunks.json").exists()
    assert foreign.read_text(encoding="utf-8") == "чужое"
    assert beside.read_text(encoding="utf-8") == "тоже чужое"
    assert upgrade(conn, vault, DIM) == {"upgraded": False}


@pytest.mark.anyio
async def test_a_moved_vault_and_foreign_ids_are_carried_by_chunk_id(project):
    """A vault moved to another folder has another workspace name; a vector file
    may hold ids that are not ours and lack some of ours."""
    project_json, source, conn = project
    vault, workspace = await _index_of_version_0_1(project_json, source, conn)
    moved_to = workspace.parent / "aec-0000000000000000"
    workspace.rename(moved_to)
    path = moved_to / "vdb_chunks.json"
    stored = json.loads(path.read_text(encoding="utf-8"))
    stored["data"][0]["__id__"] = "чужой-идентификатор"
    path.write_text(json.dumps(stored), encoding="utf-8")

    moved = upgrade(conn, vault, DIM)

    assert moved == {"upgraded": False, "carried": 2, "missing": 1}
    assert read_format(project_json) == 1


@pytest.mark.anyio
async def test_a_broken_or_other_width_file_is_skipped_and_the_next_ingest_embeds(project):
    project_json, source, conn = project
    vault, workspace = await _index_of_version_0_1(project_json, source, conn)
    (workspace / "vdb_chunks.json").write_text('{"embedding_dim": 32, "data": [', encoding="utf-8")

    assert upgrade(conn, vault, DIM) == {"upgraded": False, "carried": 0, "missing": 3}
    assert upgrade(conn, vault, DIM + 1)["carried"] == 0

    embed = CountingEmbedding()
    await ingest(conn, embed, roots(source), parser=fake_parser)
    moved = upgrade(conn, vault, DIM)

    assert embed.texts == 3
    assert moved["upgraded"] is True
    assert read_format(project_json) == INDEX_FORMAT


@pytest.mark.anyio
async def test_an_interrupted_move_resumes_with_what_is_left(project):
    project_json, source, conn = project
    vault, _workspace = await _index_of_version_0_1(project_json, source, conn)
    upgrade(conn, vault, DIM)
    # As if the move had stopped after the first batch: one vector gone again.
    rowid = conn.execute("SELECT id FROM chunks ORDER BY id LIMIT 1").fetchone()[0]
    project_json.write_text(
        json.dumps(
            {
                k: v
                for k, v in json.loads(project_json.read_text("utf-8")).items()
                if k != "index_format"
            }
        ),
        encoding="utf-8",
    )
    conn.execute("DELETE FROM chunk_vectors WHERE rowid = ?", (rowid,))
    conn.commit()

    moved = upgrade(conn, vault, DIM)

    # The file was retired with the first move, so the chunk waits for an ingest.
    assert moved == {"upgraded": False, "carried": 0, "missing": 1}


@pytest.mark.anyio
async def test_chunks_of_a_file_that_failed_in_0_1_cost_nothing(project):
    """Review of T93: rows of a file 0.1 could not finish are not consumed — the
    next run re-reads that file, so its old rows must not be embedded."""
    project_json, source, conn = project
    vault, _workspace = await _index_of_version_0_1(project_json, source, conn)
    conn.execute("DELETE FROM ingested_files WHERE rel_path = 'ОВ.pdf'")
    conn.commit()

    moved = upgrade(conn, vault, DIM)

    assert moved["upgraded"] is True and moved["carried"] == 2


@pytest.mark.anyio
async def test_a_graph_document_moves_to_lightrag_db_and_the_files_go(project):
    """Review of T93: in a project with a graph the 0.1 files stayed. Since T94
    the graph's documents move into ``lightrag.db`` and the files are removed."""
    from aec_rag.lightrag_bridge import document_id
    from aec_rag.lightrag_storage import STORE_FILE

    project_json, source, conn = project
    vault, workspace = await _index_of_version_0_1(project_json, source, conn)
    conn.execute("INSERT INTO graph_documents VALUES ('tasks', 'ЭОМ.pdf', 'sha', 2, 'now')")
    conn.commit()

    moved = upgrade(conn, vault, DIM)

    assert moved["upgraded"] is True and moved["graph"]["documents"] == 1
    assert moved["graph"]["vectors_chunks"] == 2
    assert not (workspace / "vdb_chunks.json").exists()
    assert (index_dir(vault) / STORE_FILE).is_file()
    assert read_format(project_json) == INDEX_FORMAT
    rag = await open_index(
        vault,
        RagSettings(embedding_model="stub", embedding_dim=DIM),
        embedding_func=word_embedding(),
        llm_func=forbidden_llm,
    )
    assert await rag.doc_status.get_by_id(document_id("tasks", "ЭОМ.pdf")) is not None
    assert await rag.doc_status.get_by_id(document_id("tasks", "ОВ.pdf")) is None
    await rag.finalize_storages()


@pytest.mark.anyio
async def test_the_server_moves_an_old_index_on_its_first_search(project, monkeypatch):
    """`rag_query` on a 0.1 project: the server carries the vectors over first
    and answers by meaning, without a model call for the move."""
    import aec_rag.server as server_module
    from aec_rag.server import build_server
    from mcp_harness import connected_session
    from rag_stubs import call

    project_json, source, conn = project
    vault, _workspace = await _index_of_version_0_1(project_json, source, conn)
    embed = CountingEmbedding()

    async def stub_embedder(_vault, _settings, **_):
        return embed

    monkeypatch.setattr(server_module, "open_embedder", stub_embedder)
    monkeypatch.setattr(server_module, "load_settings", lambda _path: RagSettings("stub", DIM))
    server = build_server(project_json)

    async with connected_session(server) as client:
        result = await call(client, "rag_query", {"query": "Нагрузка", "top_k": 3})

    assert read_format(project_json) == INDEX_FORMAT
    assert embed.texts == 1  # the question, and nothing for the move
    assert result["chunks"][0]["rel_path"] == "ОВ.pdf"
    assert result["chunks"][0]["match"] in ("vector", "both")
