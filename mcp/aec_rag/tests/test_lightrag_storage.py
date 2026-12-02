"""LightRAG's storages on SQLite (task T94, decision 0026).

The contract is LightRAG's: every test makes the same calls on our storage and
on the one it replaces (``JsonKVStorage``, ``NanoVectorDBStorage``,
``NetworkXStorage``, ``JsonDocStatusStorage``) and compares the answers. When a
new LightRAG changes what its storages answer, these are the tests that say so.
"""

from __future__ import annotations

import json
import tracemalloc

import networkx as nx
import numpy as np
import pytest
from aec_rag import lightrag_storage as store
from aec_rag.db import open_index as open_db
from aec_rag.index_format import INDEX_FORMAT, read_format, upgrade
from aec_rag.lightrag_bridge import IndexedChunk, document_id, insert_document
from aec_rag.rag_index import (
    RagIndexError,
    RagSettings,
    drop_index,
    index_dir,
    open_index,
    workspace_of,
)
from aec_rag.store import Chunk, store_chunks
from rag_stubs import (
    DIM,
    add_scanned,
    extracting_llm,
    forbidden_llm,
    legacy_lightrag,
    make_project,
    word_embedding,
)


@pytest.fixture
def anyio_backend():
    return "asyncio"


def _config(tmp_path, name):
    return {
        "working_dir": str(tmp_path / name),
        "embedding_batch_num": 4,
        "vector_db_storage_cls_kwargs": {"cosine_better_than_threshold": 0.2},
        "max_graph_nodes": 1000,
    }


async def _pair(tmp_path, kind: str, namespace: str, **extra):
    """(ours, theirs) — initialised storages of one kind over fresh folders."""
    from lightrag.kg.json_doc_status_impl import JsonDocStatusStorage
    from lightrag.kg.json_kv_impl import JsonKVStorage
    from lightrag.kg.nano_vector_db_impl import NanoVectorDBStorage
    from lightrag.kg.networkx_impl import NetworkXStorage
    from lightrag.kg.shared_storage import initialize_share_data

    initialize_share_data()
    classes = {
        "kv": (store.AecSqliteKVStorage, JsonKVStorage),
        "vector": (store.AecSqliteVectorStorage, NanoVectorDBStorage),
        "graph": (store.AecSqliteGraphStorage, NetworkXStorage),
        "status": (store.AecSqliteDocStatusStorage, JsonDocStatusStorage),
    }[kind]
    made = []
    for side, cls in zip(("ours", "theirs"), classes, strict=True):
        (tmp_path / side).mkdir(exist_ok=True)
        storage = cls(
            namespace=namespace,
            workspace=f"ws-{side}-{kind}-{tmp_path.name}"[:60],
            global_config=_config(tmp_path, side),
            embedding_func=word_embedding() if kind != "status" else None,
            **extra,
        )
        await storage.initialize()
        made.append(storage)
    return made


# ───────────────────────────────── KV ─────────────────────────────────


@pytest.mark.anyio
async def test_kv_answers_as_json_kv(tmp_path):
    ours, theirs = await _pair(tmp_path, "kv", "text_chunks")
    for storage in (ours, theirs):
        assert await storage.is_empty()
        await storage.upsert({"a": {"content": "раз", "n": 1}, "b": {"content": "два"}})
        await storage.upsert({"a": {"content": "раз-два"}})
        await storage.delete(["b", "нет"])

    def strip(value):
        return None if value is None else {k: v for k, v in value.items() if "time" not in k}

    for call in (
        lambda s: s.get_by_id("a"),
        lambda s: s.get_by_id("нет"),
        lambda s: s.get_by_ids(["a", "b", "нет"]),
        lambda s: s.filter_keys({"a", "b", "в"}),
        lambda s: s.is_empty(),
    ):
        mine, reference = await call(ours), await call(theirs)
        if isinstance(mine, list):
            mine, reference = [strip(v) for v in mine], [strip(v) for v in reference]
        elif isinstance(mine, dict):
            mine, reference = strip(mine), strip(reference)
        assert mine == reference
    stored = await ours.get_by_id("a")
    assert stored["_id"] == "a" and stored["llm_cache_list"] == []
    assert stored["create_time"] > 0 and stored["update_time"] >= stored["create_time"]
    assert await ours.get_by_id_strict("нет") is None
    assert await ours.drop() == {"status": "success", "message": "data dropped"}
    assert await ours.is_empty()


@pytest.mark.anyio
async def test_kv_namespaces_do_not_mix(tmp_path):
    first, _ = await _pair(tmp_path, "kv", "full_docs")
    second = store.AecSqliteKVStorage(
        namespace="full_entities",
        workspace="x",
        global_config=_config(tmp_path, "ours"),
        embedding_func=None,
    )
    await second.initialize()
    await first.upsert({"doc": {"content": "текст"}})
    assert await second.get_by_id("doc") is None
    assert await second.is_empty()


# ─────────────────────────────── vectors ───────────────────────────────


@pytest.mark.anyio
async def test_vectors_answer_as_nano_vector_db(tmp_path):
    fields = {"src_id", "tgt_id", "content", "file_path"}
    ours, theirs = await _pair(tmp_path, "vector", "relationships", meta_fields=fields)
    data = {
        "rel-1": {"src_id": "ЩС-1", "tgt_id": "ТМГ-1000", "content": "щит питание трансформатор"},
        "rel-2": {"src_id": "ВРУ", "tgt_id": "ЩС-1", "content": "вводное устройство щит"},
        "rel-3": {"src_id": "Бетон", "tgt_id": "Плита", "content": "бетон плита перекрытия"},
        "skip": {"src_id": "a", "tgt_id": "b", "content": "x", "not_meta": 1},
    }
    for storage in (ours, theirs):
        await storage.upsert(json.loads(json.dumps(data)))
        await storage.index_done_callback()

    def shape(rows):
        return [
            None
            if r is None
            else {k: v for k, v in r.items() if k not in ("created_at", "__created_at__")}
            for r in rows
        ]

    assert shape(await ours.get_by_ids(["rel-1", "нет", "skip"])) == shape(
        await theirs.get_by_ids(["rel-1", "нет", "skip"])
    )
    mine = await ours.query("щит питание", top_k=2)
    reference = await theirs.query("щит питание", top_k=2)
    assert [r["id"] for r in mine] == [r["id"] for r in reference]
    for a, b in zip(mine, reference, strict=True):
        assert a["distance"] == pytest.approx(b["distance"], abs=1e-3)
        assert a["content"] == b["content"] and "not_meta" not in a

    vectors = await ours.get_vectors_by_ids(["rel-3", "нет"])
    assert list(vectors) == ["rel-3"] and len(vectors["rel-3"]) == DIM

    for storage in (ours, theirs):
        await storage.delete_entity_relation("ЩС-1")
        await storage.delete(["skip"])
        await storage.index_done_callback()
    assert shape(await ours.get_by_ids(["rel-1", "rel-2", "rel-3", "skip"])) == shape(
        await theirs.get_by_ids(["rel-1", "rel-2", "rel-3", "skip"])
    )
    assert [r["id"] for r in await ours.query("щит", top_k=5)] == [
        r["id"] for r in await theirs.query("щит", top_k=5)
    ]


@pytest.mark.anyio
async def test_an_entity_is_deleted_by_its_name(tmp_path):
    from lightrag.utils import compute_mdhash_id

    ours, _ = await _pair(tmp_path, "vector", "entities", meta_fields={"entity_name", "content"})
    key = compute_mdhash_id("ЩС-1", prefix="ent-")
    await ours.upsert({key: {"entity_name": "ЩС-1", "content": "щит"}})
    await ours.delete_entity("ЩС-1")
    assert await ours.get_by_id(key) is None
    assert await ours.query("щит", top_k=3) == []


@pytest.mark.anyio
async def test_vectors_of_another_width_are_refused(tmp_path):
    from lightrag.utils import EmbeddingFunc

    ours, _ = await _pair(tmp_path, "vector", "chunks", meta_fields={"content"})
    await ours.upsert({"c": {"content": "текст"}})

    async def wide(texts, **_):
        return np.ones((len(texts), DIM + 1), dtype=np.float32)

    other = store.AecSqliteVectorStorage(
        namespace="chunks",
        workspace="x",
        global_config=_config(tmp_path, "ours"),
        embedding_func=EmbeddingFunc(embedding_dim=DIM + 1, max_token_size=10, func=wide),
        meta_fields={"content"},
    )
    with pytest.raises(store.StoreWidthError):
        await other.initialize()


@pytest.mark.anyio
async def test_a_server_on_the_previous_model_cannot_write_after_a_rebuild(tmp_path):
    """Review T94: the rebuild empties the file while a server on the previous model
    holds it; that server's next write is refused, and the new model builds."""
    from lightrag.utils import EmbeddingFunc

    old, _ = await _pair(tmp_path, "vector", "chunks", meta_fields={"content"})
    await old.upsert({"c": {"content": "текст"}})
    store.clear(tmp_path / "ours")
    with pytest.raises(store.StoreWidthError):
        await old.upsert({"d": {"content": "ещё текст"}})

    async def wide(texts, **_):
        return np.ones((len(texts), DIM + 1), dtype=np.float32)

    new = store.AecSqliteVectorStorage(
        namespace="chunks",
        workspace="x",
        global_config=_config(tmp_path, "ours"),
        embedding_func=EmbeddingFunc(embedding_dim=DIM + 1, max_token_size=10, func=wide),
        meta_fields={"content"},
    )
    await new.initialize()
    await new.upsert({"e": {"content": "новая модель"}})
    assert (await new.get_by_id("e"))["content"] == "новая модель"
    await new.finalize()


# ───────────────────────────────── graph ─────────────────────────────────


async def _same_graph(ours, theirs):
    for storage in (ours, theirs):
        await storage.upsert_node("А", {"entity_id": "А", "entity_type": "Конструкция"})
        await storage.upsert_node("А", {"description": "плита"})
        await storage.upsert_nodes_batch([("Б", {"entity_id": "Б"}), ("В", {"entity_id": "В"})])
        await storage.upsert_edge("А", "Б", {"weight": 1.0, "keywords": "опирание"})
        await storage.upsert_edge("Б", "А", {"description": "плита на балке"})
        await storage.upsert_edges_batch(
            [("Б", "В", {"weight": 2.0}), ("В", "Г", {"weight": 0.5}), ("Д", "Д", {"weight": 1.0})]
        )
        await storage.upsert_node("Е", {"entity_id": "Е"})


@pytest.mark.anyio
async def test_the_graph_answers_as_networkx_on_all_26_operations(tmp_path):
    ours, theirs = await _pair(tmp_path, "graph", "chunk_entity_relation")
    await _same_graph(ours, theirs)

    def norm(value):
        if isinstance(value, list) and value and isinstance(value[0], tuple):
            return sorted(value)
        if isinstance(value, set):
            return sorted(value)
        if isinstance(value, list) and value and isinstance(value[0], dict):
            return sorted(json.dumps(v, sort_keys=True, ensure_ascii=False) for v in value)
        if isinstance(value, dict):
            return {
                str(k): sorted(v) if isinstance(v, list) else v for k, v in sorted(value.items())
            }
        return value

    calls = {
        "has_node": lambda s: s.has_node("А"),
        "has_node missing": lambda s: s.has_node("Я"),
        "has_edge reversed": lambda s: s.has_edge("Б", "А"),
        "node_degree": lambda s: s.node_degree("Б"),
        "node_degree self-loop": lambda s: s.node_degree("Д"),
        "node_degree missing": lambda s: s.node_degree("Я"),
        "edge_degree": lambda s: s.edge_degree("А", "Б"),
        "get_node": lambda s: s.get_node("А"),
        "get_node created by an edge": lambda s: s.get_node("Г"),
        "get_node missing": lambda s: s.get_node("Я"),
        "get_edge merged": lambda s: s.get_edge("А", "Б"),
        "get_edge missing": lambda s: s.get_edge("А", "В"),
        "get_node_edges": lambda s: s.get_node_edges("Б"),
        "get_node_edges isolated": lambda s: s.get_node_edges("Е"),
        "get_node_edges missing": lambda s: s.get_node_edges("Я"),
        "get_nodes_batch": lambda s: s.get_nodes_batch(["А", "Г", "Я"]),
        "node_degrees_batch": lambda s: s.node_degrees_batch(["А", "Б", "Я"]),
        "edge_degrees_batch": lambda s: s.edge_degrees_batch([("А", "Б"), ("В", "Г")]),
        "get_edges_batch": lambda s: s.get_edges_batch(
            [{"src": "Б", "tgt": "А"}, {"src": "А", "tgt": "Г"}]
        ),
        "get_nodes_edges_batch": lambda s: s.get_nodes_edges_batch(["Б", "Е", "Я"]),
        "has_nodes_batch": lambda s: s.has_nodes_batch(["А", "Я", "Г"]),
        "get_all_labels": lambda s: s.get_all_labels(),
        "get_popular_labels": lambda s: s.get_popular_labels(4),
        "search_labels": lambda s: s.search_labels("б"),
        "get_all_nodes": lambda s: s.get_all_nodes(),
    }
    for name, call in calls.items():
        assert norm(await call(ours)) == norm(await call(theirs)), name

    def edges(storage_edges):
        return sorted(
            (min(e["source"], e["target"]), max(e["source"], e["target"]), e.get("weight"))
            for e in storage_edges
        )

    assert edges(await ours.get_all_edges()) == edges(await theirs.get_all_edges())

    for label, depth, limit in (("*", 3, 1000), ("*", 3, 3), ("А", 1, 1000), ("А", 3, 2)):
        mine = await ours.get_knowledge_graph(label, max_depth=depth, max_nodes=limit)
        reference = await theirs.get_knowledge_graph(label, max_depth=depth, max_nodes=limit)
        assert sorted(n.id for n in mine.nodes) == sorted(n.id for n in reference.nodes)
        assert sorted(e.id for e in mine.edges) == sorted(e.id for e in reference.edges)
        assert mine.is_truncated == reference.is_truncated, (label, depth, limit)
    assert (await ours.get_knowledge_graph("Я")).nodes == []

    for storage in (ours, theirs):
        await storage.remove_edges([("В", "Б")])
        await storage.delete_node("Г")
        await storage.remove_nodes(["Д", "Я"])
    for name, call in calls.items():
        assert norm(await call(ours)) == norm(await call(theirs)), f"after delete: {name}"

    assert await ours.drop() == {"status": "success", "message": "data dropped"}
    assert await ours.get_all_labels() == []


# ───────────────────────────── document register ─────────────────────────────


@pytest.mark.anyio
async def test_the_document_register_answers_as_json_doc_status(tmp_path):
    from lightrag.base import DocStatus

    ours, theirs = await _pair(tmp_path, "status", "doc_status")
    record = {
        "status": "processed",
        "content_summary": "кратко",
        "content_length": 10,
        "chunks_count": 2,
        "chunks_list": ["doc-1-a", "doc-1-b"],
        "file_path": "tasks › ЭОМ.pdf",
        "created_at": "2026-11-27T00:00:00",
        "updated_at": "2026-11-27T00:00:00",
        "track_id": "t-1",
        "metadata": {"process_options": ""},
    }
    for storage in (ours, theirs):
        await storage.upsert(
            {
                "doc-1": json.loads(json.dumps(record)),
                "doc-2": {**json.loads(json.dumps(record)), "status": "pending"},
            }
        )
        await storage.update_doc_status_fields("doc-2", {"error_msg": "нет"})
    assert await ours.get_status_counts() == await theirs.get_status_counts()
    assert set(await ours.get_docs_by_statuses([DocStatus.PROCESSED])) == {"doc-1"}
    assert set(await ours.get_docs_by_statuses([DocStatus.PENDING])) == set(
        await theirs.get_docs_by_statuses([DocStatus.PENDING])
    )
    assert await ours.get_by_id("doc-2") == await theirs.get_by_id("doc-2")
    assert await ours.filter_keys({"doc-1", "doc-3"}) == await theirs.filter_keys(
        {"doc-1", "doc-3"}
    )
    assert (await ours.get_doc_by_file_path("tasks › ЭОМ.pdf")) is not None
    page = await ours.get_docs_by_statuses_page([DocStatus.PROCESSED, DocStatus.PENDING], limit=1)
    assert len(page.docs) == 1
    await ours.delete(["doc-1"])
    assert await ours.get_by_id("doc-1") is None
    assert await ours.drop() == {"status": "success", "message": "data dropped"}
    assert await ours.is_empty()


# ─────────────────────── LightRAG on our storages ───────────────────────


@pytest.fixture
def project(tmp_path):
    project_json, source = make_project(tmp_path)
    conn = open_db(project_json.parent / "index.db")
    yield project_json, source, conn
    conn.close()


def _chunks(conn, project_json, source, rel_path, texts):
    add_scanned(project_json, source, rel_path, "\n".join(texts))
    sha = conn.execute("SELECT sha256 FROM files WHERE rel_path = ?", (rel_path,)).fetchone()[0]
    ids = store_chunks(conn, "tasks", rel_path, sha, [Chunk(text=t) for t in texts])
    return [IndexedChunk(chunk_id=i, text=t) for i, t in zip(ids, texts, strict=True)]


@pytest.mark.anyio
async def test_a_graph_of_one_document_is_built_on_a_mock_model(project):
    project_json, source, conn = project
    vault = project_json.parent.parent
    calls: list[str] = []
    settings = RagSettings(embedding_model="stub", embedding_dim=DIM)
    rag = await open_index(
        vault, settings, embedding_func=word_embedding(), llm_func=extracting_llm(calls)
    )
    chunks = _chunks(conn, project_json, source, "ЭОМ.pdf", ["Трансформатор ТМГ-1000 питает ЩС-1"])

    await insert_document(
        rag, source_id="tasks", rel_path="ЭОМ.pdf", chunks=chunks, build_graph=True
    )

    assert calls, "извлечение не вызвало модель"
    assert await rag.chunk_entity_relation_graph.has_edge("ЩС-1", "ТМГ-1000")
    hits = await rag.entities_vdb.query("ТМГ-1000", top_k=5)
    assert any(hit.get("entity_name") == "ТМГ-1000" for hit in hits)
    directory = index_dir(vault)
    assert (directory / store.STORE_FILE).is_file()
    left = [
        p.name for p in directory.rglob("*") if p.is_file() and p.suffix in (".json", ".graphml")
    ]
    assert left == ["aec-index.json"], left
    # The same document again: nothing changes, nothing is extracted twice.
    calls.clear()
    await insert_document(
        rag, source_id="tasks", rel_path="ЭОМ.pdf", chunks=chunks, build_graph=True
    )
    assert calls == []
    await rag.finalize_storages()


@pytest.mark.anyio
async def test_opening_an_index_reads_nothing_whole(project):
    """A graph of 20 000 entities and as many relations: opening LightRAG on it
    allocates a few megabytes at most, not the graph."""
    project_json, _source, conn = project
    vault = project_json.parent.parent
    directory = index_dir(vault)
    directory.mkdir(parents=True)
    database = store._acquire(str(store.store_path(directory)))
    description = "описание сущности " * 20
    with database.write() as db:
        db.execute("INSERT INTO meta VALUES ('imported_from_files', 'now')")
        store._merge_nodes(
            db,
            store.GRAPH_NAMESPACE,
            [
                (f"узел {i}", {"entity_id": f"узел {i}", "description": description})
                for i in range(20_000)
            ],
        )
        store._merge_edges(
            db,
            store.GRAPH_NAMESPACE,
            [
                (f"узел {i}", f"узел {(i * 7 + 1) % 20_000}", {"description": description})
                for i in range(20_000)
            ],
        )
        db.executemany(
            "INSERT INTO kv (namespace, id, value) VALUES ('text_chunks', ?, ?)",
            [(f"c{i}", json.dumps({"content": description * 5})) for i in range(20_000)],
        )
    store._release(database)
    size = store.store_path(directory).stat().st_size

    tracemalloc.start()
    rag = await open_index(
        vault,
        RagSettings(embedding_model="stub", embedding_dim=DIM),
        embedding_func=word_embedding(),
        llm_func=forbidden_llm,
    )
    assert await rag.chunk_entity_relation_graph.has_node("узел 5")
    assert (await rag.text_chunks.get_by_id("c7"))["content"].startswith("описание")
    _now, peak = tracemalloc.get_traced_memory()
    tracemalloc.stop()

    assert size > 30 * 2**20
    assert peak < 8 * 2**20, f"при открытии выделено {peak / 2**20:.1f} МиБ"
    await rag.finalize_storages()


# ───────────────────────── the move from the files ─────────────────────────


async def _legacy_graph(project_json, source, conn):
    """What LightRAG's file storages left: a graph document and a level-1-only
    one (0.1), written with LightRAG's own default storages."""
    vault = project_json.parent.parent
    directory = index_dir(vault)
    rag = await legacy_lightrag(vault, extracting_llm([]))
    graph_chunks = _chunks(conn, project_json, source, "ЭОМ.pdf", ["ТМГ-1000 питает ЩС-1"])
    flat_chunks = _chunks(conn, project_json, source, "ОВ.pdf", ["Нагрузка вентиляции"])
    await insert_document(
        rag, source_id="tasks", rel_path="ЭОМ.pdf", chunks=graph_chunks, build_graph=True
    )
    await insert_document(
        rag, source_id="tasks", rel_path="ОВ.pdf", chunks=flat_chunks, build_graph=False
    )
    await rag.finalize_storages()
    conn.execute("INSERT INTO graph_documents VALUES ('tasks', 'ЭОМ.pdf', 'sha', 1, 'now')")
    for rowid, text in conn.execute("SELECT id, text FROM chunks").fetchall():
        from aec_rag.vectors import store_vectors

        store_vectors(conn, [rowid], (await word_embedding()([text])))
    conn.commit()
    workspace = directory / workspace_of(vault)
    assert (workspace / "graph_chunk_entity_relation.graphml").is_file()
    return vault, workspace


@pytest.mark.anyio
async def test_a_graph_of_the_previous_format_moves_once_without_a_model(project):
    project_json, source, conn = project
    vault, workspace = await _legacy_graph(project_json, source, conn)
    foreign = workspace / "заметки.txt"
    foreign.write_text("чужое", encoding="utf-8")
    before = nx.read_graphml(workspace / "graph_chunk_entity_relation.graphml")

    moved = upgrade(conn, vault, DIM)

    assert moved["upgraded"] is True and moved["graph"]["documents"] == 1
    assert moved["graph"]["nodes"] == before.number_of_nodes()
    assert read_format(project_json) == INDEX_FORMAT
    assert sorted(p.name for p in workspace.iterdir()) == ["заметки.txt"]
    assert foreign.read_text(encoding="utf-8") == "чужое"

    rag = await open_index(
        vault,
        RagSettings(embedding_model="stub", embedding_dim=DIM),
        embedding_func=word_embedding(),
        llm_func=forbidden_llm,
    )
    graph_doc, flat_doc = document_id("tasks", "ЭОМ.pdf"), document_id("tasks", "ОВ.pdf")
    assert await rag.doc_status.get_by_id(graph_doc) is not None
    # Level 1 of 0.1 stays behind: it lives in index.db.
    assert await rag.doc_status.get_by_id(flat_doc) is None
    assert await rag.full_docs.get_by_id(flat_doc) is None
    assert sorted(await rag.chunk_entity_relation_graph.get_all_labels()) == sorted(before.nodes)
    for u, v, data in before.edges(data=True):
        assert (await rag.chunk_entity_relation_graph.get_edge(u, v))["weight"] == data["weight"]
    hits = await rag.entities_vdb.query("ТМГ-1000", top_k=5)
    assert any(hit.get("entity_name") == "ТМГ-1000" for hit in hits)
    flat_chunks = [
        row[0] for row in conn.execute("SELECT chunk_id FROM chunks WHERE rel_path = 'ОВ.pdf'")
    ]
    flat_keys = [f"{flat_doc}-{chunk_id}" for chunk_id in flat_chunks]
    assert flat_keys
    assert await rag.text_chunks.get_by_ids(flat_keys) == [None] * len(flat_keys)
    assert await rag.chunks_vdb.get_by_ids(flat_keys) == [None] * len(flat_keys)
    graph_keys = [
        f"{graph_doc}-{row[0]}"
        for row in conn.execute("SELECT chunk_id FROM chunks WHERE rel_path = 'ЭОМ.pdf'")
    ]
    assert set(await rag.chunks_vdb.get_vectors_by_ids(graph_keys)) == set(graph_keys)
    # Removing the graph document works on the moved register.
    assert (await rag.adelete_by_doc_id(graph_doc)).status == "success"
    assert await rag.chunk_entity_relation_graph.has_node("ТМГ-1000") is False
    await rag.finalize_storages()
    assert upgrade(conn, vault, DIM) == {"upgraded": False}


@pytest.mark.anyio
async def test_adding_to_the_graph_carries_the_old_graph_first(project):
    """Review of T93: the graph path opens LightRAG without `upgrade` — the
    old graph must be carried before LightRAG writes, not lost beside it."""
    project_json, source, conn = project
    vault, workspace = await _legacy_graph(project_json, source, conn)

    rag = await open_index(
        vault,
        RagSettings(embedding_model="stub", embedding_dim=DIM),
        embedding_func=word_embedding(),
        llm_func=extracting_llm([]),
    )
    assert await rag.chunk_entity_relation_graph.has_node("ЩС-1")
    # The files stay until `upgrade` has taken level 1 from them.
    assert (workspace / "vdb_chunks.json").is_file()
    await rag.finalize_storages()
    assert upgrade(conn, vault, DIM)["upgraded"] is True
    assert not (workspace / "vdb_chunks.json").exists()


@pytest.mark.anyio
async def test_retiring_removes_files_only_in_the_folders_carried(project):
    """Review of stage 5: the files were removed in every workspace folder found at
    retire time, so a folder that appeared after the move lost its files uncarried."""
    project_json, source, conn = project
    vault, workspace = await _legacy_graph(project_json, source, conn)
    rag = await open_index(
        vault,
        RagSettings(embedding_model="stub", embedding_dim=DIM),
        embedding_func=word_embedding(),
        llm_func=extracting_llm([]),
    )
    await rag.finalize_storages()
    late = workspace.parent / "appeared-after-the-move"
    late.mkdir()
    (late / "kv_store_doc_status.json").write_text("{}", encoding="utf-8")

    assert upgrade(conn, vault, DIM)["upgraded"] is True

    assert not (workspace / "vdb_chunks.json").exists()
    assert (late / "kv_store_doc_status.json").is_file()


@pytest.mark.anyio
async def test_a_broken_graph_file_keeps_the_files_and_level_one(project):
    project_json, source, conn = project
    vault, workspace = await _legacy_graph(project_json, source, conn)
    (workspace / "graph_chunk_entity_relation.graphml").write_text("<graphml", encoding="utf-8")

    moved = upgrade(conn, vault, DIM)

    assert moved["upgraded"] is False and "graph_error" in moved
    assert (workspace / "kv_store_doc_status.json").is_file()
    assert read_format(project_json) < INDEX_FORMAT
    assert not store.imported(index_dir(vault))


@pytest.mark.anyio
@pytest.mark.parametrize(
    "name",
    [
        "kv_store_doc_status.json",
        "kv_store_full_entities.json",
        "kv_store_text_chunks.json",
        "kv_store_llm_response_cache.json",
        "vdb_entities.json",
        "vdb_relationships.json",
        "vdb_chunks.json",
    ],
)
async def test_an_unreadable_file_moves_nothing_and_keeps_every_file(project, name):
    """Review of T94: a file that cannot be read was skipped, the move declared
    done and the files deleted — its content lost for good. Now nothing moves."""
    project_json, source, conn = project
    vault, workspace = await _legacy_graph(project_json, source, conn)
    before = sorted(p.name for p in workspace.iterdir())
    if name.startswith("vdb_") and name != "vdb_chunks.json":
        # Another width is as unusable as a broken file.
        stored = json.loads((workspace / name).read_text(encoding="utf-8"))
        stored["embedding_dim"] = DIM + 1
        (workspace / name).write_text(json.dumps(stored), encoding="utf-8")
    else:
        (workspace / name).write_text("{обрезан", encoding="utf-8")

    moved = upgrade(conn, vault, DIM)

    assert moved["upgraded"] is False, moved
    if name == "vdb_chunks.json":
        # Level 1 is carried from index.db's own vectors here, so only the
        # graph's chunks are at stake: still nothing moves.
        assert "graph_error" in moved
    assert name in moved.get("graph_error", name)
    assert sorted(p.name for p in workspace.iterdir()) == before
    assert not store.imported(index_dir(vault))
    with pytest.raises(RagIndexError, match="не перенесён"):
        await open_index(
            vault,
            RagSettings(embedding_model="stub", embedding_dim=DIM),
            embedding_func=word_embedding(),
            llm_func=forbidden_llm,
        )


@pytest.mark.anyio
async def test_a_failed_move_is_not_read_again_until_the_files_change(project, monkeypatch):
    project_json, source, conn = project
    vault, workspace = await _legacy_graph(project_json, source, conn)
    broken = workspace / "kv_store_full_docs.json"
    broken.write_text("{", encoding="utf-8")
    assert "graph_error" in upgrade(conn, vault, DIM)

    reads: list[str] = []
    real = store._carry_folder

    def counting(*args, **kwargs):
        reads.append("read")
        return real(*args, **kwargs)

    monkeypatch.setattr(store, "_carry_folder", counting)
    assert "graph_error" in upgrade(conn, vault, DIM)
    assert reads == []

    broken.write_text("{}", encoding="utf-8")
    moved = upgrade(conn, vault, DIM)
    assert reads == ["read"] and moved["upgraded"] is True


@pytest.mark.anyio
async def test_a_graph_left_in_the_folder_of_an_old_path_is_carried(project):
    """Review of T94: a vault moved in 0.1 has its graph under the old
    workspace name and level-1 records under the new one; both are carried and
    only then do the files go."""
    project_json, source, conn = project
    vault, workspace = await _legacy_graph(project_json, source, conn)
    old = workspace.parent / "aec-0000000000000old"
    workspace.rename(old)
    workspace.mkdir()
    (workspace / "kv_store_doc_status.json").write_text("{}", encoding="utf-8")

    moved = upgrade(conn, vault, DIM)

    assert moved["upgraded"] is True and moved["graph"]["folders"] == 2
    assert moved["graph"]["documents"] == 1 and moved["graph"]["nodes"] > 0
    assert list(old.iterdir()) == [] and list(workspace.iterdir()) == []
    rag = await open_index(
        vault,
        RagSettings(embedding_model="stub", embedding_dim=DIM),
        embedding_func=word_embedding(),
        llm_func=forbidden_llm,
    )
    assert await rag.chunk_entity_relation_graph.has_node("ЩС-1")
    assert await rag.doc_status.get_by_id(document_id("tasks", "ЭОМ.pdf")) is not None
    await rag.finalize_storages()


@pytest.mark.anyio
async def test_a_storage_used_after_finalize_refuses_instead_of_holding_the_file(tmp_path):
    from lightrag.exceptions import StorageNotInitializedError

    ours, _ = await _pair(tmp_path, "kv", "full_docs")
    await ours.finalize()
    with pytest.raises(StorageNotInitializedError):
        await ours.get_by_id("x")


@pytest.mark.anyio
async def test_a_rebuild_empties_the_store_even_while_it_is_open(project):
    project_json, source, conn = project
    vault = project_json.parent.parent
    rag = await open_index(
        vault,
        RagSettings(embedding_model="stub", embedding_dim=DIM),
        embedding_func=word_embedding(),
        llm_func=extracting_llm([]),
    )
    chunks = _chunks(conn, project_json, source, "ЭОМ.pdf", ["ТМГ-1000 питает ЩС-1"])
    await insert_document(
        rag, source_id="tasks", rel_path="ЭОМ.pdf", chunks=chunks, build_graph=True
    )
    beside = index_dir(vault) / "чужой.txt"
    beside.write_text("x", encoding="utf-8")

    drop_index(vault)  # the server's LightRAG still holds the file

    assert (index_dir(vault) / store.STORE_FILE).is_file()
    assert not beside.exists()
    assert await rag.chunk_entity_relation_graph.get_all_labels() == []
    assert await rag.doc_status.is_empty()
    await rag.finalize_storages()


@pytest.mark.anyio
async def test_the_server_lets_the_old_graph_go_when_the_model_changes(project, monkeypatch):
    """Review of T94: after a rebuild for another model the server opens the
    graph again — and finalizes the previous model's instance first."""
    import aec_rag.server as server_module
    from aec_rag.server import build_server

    project_json, _source, _conn = project
    server = build_server(project_json)
    state = server.rag_state
    closed: list[str] = []

    class Old:
        async def finalize_storages(self):
            closed.append("old")

    async def embedder():
        state._embedder_model = "новая"
        return word_embedding()

    async def reopen(_vault, _settings, **_):
        return "новый граф"

    state._index, state._index_model = Old(), "прежняя"
    monkeypatch.setattr(state, "embedder", embedder)
    monkeypatch.setattr(server_module, "open_index", reopen)
    monkeypatch.setattr(server_module, "load_settings", lambda _path: None)

    assert await state.index() == "новый граф"
    assert closed == ["old"] and state._index_model == "новая"
    assert await state.index() == "новый граф" and closed == ["old"]
