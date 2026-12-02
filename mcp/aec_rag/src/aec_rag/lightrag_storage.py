"""LightRAG's storages on SQLite (task T94, decision 0026).

LightRAG 1.5.7 ships file storages that read everything into memory when the
index opens — the JSON KV stores, NanoVectorDB, the NetworkX graph — and rewrite
whole files on every save. It ships no SQLite storage (its SQL storages are
PostgreSQL), so these are ours, written to its storage interfaces
(``lightrag.base``) and registered in its storage registry
(``lightrag.kg.STORAGES``) by :func:`register`.

Everything lives in one file, ``.aecpilot/lightrag/lightrag.db``:

* ``kv`` — every KV namespace (texts of chunks, documents, the extraction
  cache, entity and relation bookkeeping) and the document register;
* ``vdb`` and one sqlite-vec table per vector namespace (entities, relations,
  chunks), cosine distance, as level 1 in ``index.db`` (:mod:`aec_rag.vectors`);
* ``graph_nodes`` / ``graph_edges`` — the knowledge graph, undirected like
  LightRAG's NetworkX graph: an edge is stored once under its two ends in
  sorted order, and its first orientation is kept for :meth:`get_all_edges`.

Nothing is read at open. A call reads the rows it needs, so memory holds what
the current request needs and SQLite's page cache. Every write is committed
when the call returns, which is why :meth:`index_done_callback` has nothing to
do: a stopped or failed run keeps what it wrote, the same as LightRAG's
PostgreSQL storages, and LightRAG's own document register decides what is
redone.

The semantics copy the storages they replace: KV records carry ``_id``,
``create_time`` and ``update_time``; a node or edge upsert merges attributes
into the ones already stored (``networkx`` ``add_node``/``add_edge``); an edge
creates its missing ends with no attributes; degree counts a self-loop twice.
Tests of the contract (``test_lightrag_storage.py``) compare them with
LightRAG's own storages on the same calls.

The document register reuses LightRAG's own JSON implementation
(``JsonDocStatusStorage``) over a mapping backed by ``kv`` instead of its
in-memory dict: its twenty scheduling queries are LightRAG's code, not a copy
of it, and the contract tests are what notices when a new version moves.
"""

from __future__ import annotations

import base64
import contextlib
import json
import logging
import os
import re
import sqlite3
import threading
import time
import uuid
import zlib
from collections.abc import Iterator, MutableMapping
from dataclasses import dataclass
from pathlib import Path
from typing import Any, ClassVar

import numpy as np
from lightrag.base import BaseGraphStorage, BaseKVStorage, BaseVectorStorage
from lightrag.kg.json_doc_status_impl import JsonDocStatusStorage

STORE_FILE = "lightrag.db"
KV_STORAGE = "AecSqliteKVStorage"
VECTOR_STORAGE = "AecSqliteVectorStorage"
GRAPH_STORAGE = "AecSqliteGraphStorage"
DOC_STATUS_STORAGE = "AecSqliteDocStatusStorage"

# sqlite-vec refuses a k-nearest query above this (see aec_rag.vectors.MAX_K).
_MAX_K = 4096
_SCAN_BATCH = 500
_BUSY_TIMEOUT_MS = 30_000

_SCHEMA = """
CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT NOT NULL) WITHOUT ROWID;
CREATE TABLE IF NOT EXISTS kv (
    namespace TEXT NOT NULL,
    id TEXT NOT NULL,
    value TEXT NOT NULL,
    PRIMARY KEY (namespace, id)
) WITHOUT ROWID;
CREATE TABLE IF NOT EXISTS vdb (
    rowid INTEGER PRIMARY KEY,
    namespace TEXT NOT NULL,
    id TEXT NOT NULL,
    src_id TEXT,
    tgt_id TEXT,
    created_at INTEGER,
    data TEXT NOT NULL,
    UNIQUE (namespace, id)
);
CREATE INDEX IF NOT EXISTS vdb_src ON vdb (namespace, src_id);
CREATE INDEX IF NOT EXISTS vdb_tgt ON vdb (namespace, tgt_id);
CREATE TABLE IF NOT EXISTS graph_nodes (
    namespace TEXT NOT NULL,
    id TEXT NOT NULL,
    data TEXT NOT NULL,
    PRIMARY KEY (namespace, id)
) WITHOUT ROWID;
CREATE TABLE IF NOT EXISTS graph_edges (
    namespace TEXT NOT NULL,
    a TEXT NOT NULL,
    b TEXT NOT NULL,
    source TEXT NOT NULL,
    target TEXT NOT NULL,
    data TEXT NOT NULL,
    PRIMARY KEY (namespace, a, b)
) WITHOUT ROWID;
CREATE INDEX IF NOT EXISTS graph_edges_b ON graph_edges (namespace, b);
"""

_log = logging.getLogger(__name__)


# ─────────────────────────────── the database ───────────────────────────────


class StoreWidthError(ValueError):
    """The vectors already stored are of another width: another model built them."""


class _Database:
    """One connection per file per process, shared by the storages of an index.

    Ten storages of one LightRAG instance would otherwise hold ten connections
    and ten page caches. Calls come from the event loop, and occasionally from
    a worker thread, so the connection is guarded by a lock and every write is
    one short transaction — no transaction stays open across an ``await``.
    """

    def __init__(self, path: str) -> None:
        from aec_rag.vectors import load_extension

        self.path = path
        self.lock = threading.RLock()
        self.conn = sqlite3.connect(path, check_same_thread=False, isolation_level=None)
        load_extension(self.conn)
        self.conn.execute(f"PRAGMA busy_timeout = {_BUSY_TIMEOUT_MS}")
        self.conn.executescript(_SCHEMA)
        self.users = 0

    @contextlib.contextmanager
    def write(self) -> Iterator[sqlite3.Connection]:
        with self.lock:
            self.conn.execute("BEGIN IMMEDIATE")
            try:
                yield self.conn
            except BaseException:
                # SQLite may have rolled back already (I/O error, disk full):
                # the original error is the one to see.
                with contextlib.suppress(sqlite3.OperationalError):
                    self.conn.execute("ROLLBACK")
                raise
            self.conn.execute("COMMIT")

    @contextlib.contextmanager
    def read(self) -> Iterator[sqlite3.Connection]:
        with self.lock:
            yield self.conn


_databases: dict[str, _Database] = {}
_databases_lock = threading.Lock()


def _acquire(path: str) -> _Database:
    key = os.path.normcase(os.path.abspath(path))
    with _databases_lock:
        database = _databases.get(key)
        if database is None:
            database = _databases[key] = _Database(path)
        database.users += 1
        return database


def _release(database: _Database) -> None:
    key = os.path.normcase(os.path.abspath(database.path))
    with _databases_lock:
        database.users -= 1
        if database.users <= 0 and _databases.get(key) is database:
            del _databases[key]
            database.conn.close()


def store_path(working_dir: Path | str) -> Path:
    """Where the storages of an index live: ``<working_dir>/lightrag.db``."""
    return Path(working_dir) / STORE_FILE


def _dumps(value: Any) -> str:
    return json.dumps(value, ensure_ascii=False)


def _ids_json(ids: Any) -> str:
    return json.dumps([str(identifier) for identifier in ids], ensure_ascii=False)


class _StoreMixin:
    """Binding to the file, shared by the four storage classes."""

    _db: _Database | None = None

    def _open_store(self) -> None:
        if self._db is None:
            self._db = _acquire(str(store_path(self.global_config["working_dir"])))

    def _store(self) -> _Database:
        if self._db is None:
            # Used before ``initialize`` or after ``finalize``: reopening here
            # would hold the file with nobody to release it.
            from lightrag.exceptions import StorageNotInitializedError

            raise StorageNotInitializedError(type(self).__name__)
        return self._db

    async def initialize(self) -> None:
        self._open_store()

    async def finalize(self) -> None:
        if self._db is not None:
            _release(self._db)
            self._db = None

    async def index_done_callback(self) -> None:
        # Every write is already committed (module docstring).
        return None


def _result(error: Exception | None) -> dict[str, str]:
    if error is None:
        return {"status": "success", "message": "data dropped"}
    return {"status": "error", "message": str(error)}


# ──────────────────────────────────── KV ────────────────────────────────────


@dataclass
class AecSqliteKVStorage(_StoreMixin, BaseKVStorage):
    """``JsonKVStorage`` semantics in the ``kv`` table."""

    supports_strict_point_reads: ClassVar[bool] = True

    def __post_init__(self) -> None:
        self._db = None

    def _row(self, identifier: str, raw: str | None) -> dict[str, Any] | None:
        if raw is None:
            return None
        value = json.loads(raw)
        if not value:
            return None
        value.setdefault("create_time", 0)
        value.setdefault("update_time", 0)
        value["_id"] = identifier
        return value

    async def get_by_id(self, id: str) -> dict[str, Any] | None:
        with self._store().read() as conn:
            row = conn.execute(
                "SELECT value FROM kv WHERE namespace = ? AND id = ?", (self.namespace, id)
            ).fetchone()
        return self._row(id, row[0] if row else None)

    async def get_by_id_strict(self, id: str) -> dict[str, Any] | None:
        return await self.get_by_id(id)

    async def get_by_ids(self, ids: list[str]) -> list[dict[str, Any]]:
        if not ids:
            return []
        with self._store().read() as conn:
            found = dict(
                conn.execute(
                    "SELECT id, value FROM kv WHERE namespace = ? "
                    "AND id IN (SELECT value FROM json_each(?))",
                    (self.namespace, _ids_json(ids)),
                ).fetchall()
            )
        return [self._row(identifier, found.get(identifier)) for identifier in ids]

    async def filter_keys(self, keys: set[str]) -> set[str]:
        if not keys:
            return set()
        with self._store().read() as conn:
            present = {
                row[0]
                for row in conn.execute(
                    "SELECT id FROM kv WHERE namespace = ? "
                    "AND id IN (SELECT value FROM json_each(?))",
                    (self.namespace, _ids_json(keys)),
                )
            }
        return set(keys) - present

    async def upsert(self, data: dict[str, dict[str, Any]]) -> None:
        if not data:
            return
        now = int(time.time())
        with self._store().write() as conn:
            created = dict(
                conn.execute(
                    "SELECT id, json_extract(value, '$.create_time') FROM kv "
                    "WHERE namespace = ? AND id IN (SELECT value FROM json_each(?))",
                    (self.namespace, _ids_json(data)),
                ).fetchall()
            )
            rows = []
            for key, value in data.items():
                if self.namespace.endswith("text_chunks") and "llm_cache_list" not in value:
                    value["llm_cache_list"] = []
                if key in created:
                    # JsonKVStorage loses the creation time on an update; kept here.
                    value.setdefault("create_time", created[key] or 0)
                else:
                    value["create_time"] = now
                value["update_time"] = now
                value["_id"] = key
                rows.append((self.namespace, key, _dumps(value)))
            conn.executemany(
                "INSERT INTO kv (namespace, id, value) VALUES (?, ?, ?) "
                "ON CONFLICT (namespace, id) DO UPDATE SET value = excluded.value",
                rows,
            )

    async def delete(self, ids: list[str]) -> None:
        if not ids:
            return
        with self._store().write() as conn:
            conn.execute(
                "DELETE FROM kv WHERE namespace = ? AND id IN (SELECT value FROM json_each(?))",
                (self.namespace, _ids_json(ids)),
            )

    async def is_empty(self) -> bool:
        with self._store().read() as conn:
            row = conn.execute(
                "SELECT 1 FROM kv WHERE namespace = ? LIMIT 1", (self.namespace,)
            ).fetchone()
        return row is None

    async def drop(self) -> dict[str, str]:
        try:
            with self._store().write() as conn:
                conn.execute("DELETE FROM kv WHERE namespace = ?", (self.namespace,))
        except Exception as exc:  # noqa: BLE001 — their contract: report, not raise
            return _result(exc)
        return _result(None)


# ───────────────────────────── document register ─────────────────────────────


class _KVMapping(MutableMapping):
    """A ``dict`` of one ``kv`` namespace, read and written row by row.

    Handed to LightRAG's ``JsonDocStatusStorage`` in place of its in-memory
    dict. A scan reads the rows in batches by key, so it never holds the whole
    register, and a write in the middle of a scan does not disturb it.
    """

    def __init__(self, database: _Database, namespace: str) -> None:
        self._db = database
        self._namespace = namespace

    def __getitem__(self, key: str) -> Any:
        with self._db.read() as conn:
            row = conn.execute(
                "SELECT value FROM kv WHERE namespace = ? AND id = ?", (self._namespace, key)
            ).fetchone()
        if row is None:
            raise KeyError(key)
        return json.loads(row[0])

    def __setitem__(self, key: str, value: Any) -> None:
        self.update({key: value})

    def __delitem__(self, key: str) -> None:
        with self._db.write() as conn:
            cursor = conn.execute(
                "DELETE FROM kv WHERE namespace = ? AND id = ?", (self._namespace, key)
            )
        if cursor.rowcount == 0:
            raise KeyError(key)

    def __contains__(self, key: object) -> bool:
        with self._db.read() as conn:
            return (
                conn.execute(
                    "SELECT 1 FROM kv WHERE namespace = ? AND id = ?", (self._namespace, key)
                ).fetchone()
                is not None
            )

    def __len__(self) -> int:
        with self._db.read() as conn:
            return conn.execute(
                "SELECT count(*) FROM kv WHERE namespace = ?", (self._namespace,)
            ).fetchone()[0]

    def _scan(self) -> Iterator[tuple[str, str]]:
        last = ""
        first = True
        while True:
            with self._db.read() as conn:
                rows = conn.execute(
                    "SELECT id, value FROM kv WHERE namespace = ? AND (? OR id > ?) "
                    "ORDER BY id LIMIT ?",
                    (self._namespace, first, last, _SCAN_BATCH),
                ).fetchall()
            if not rows:
                return
            yield from rows
            last, first = rows[-1][0], False

    def __iter__(self) -> Iterator[str]:
        for key, _value in self._scan():
            yield key

    def keys(self):  # type: ignore[override]
        return list(iter(self))

    def items(self):  # type: ignore[override]
        for key, raw in self._scan():
            yield key, json.loads(raw)

    def values(self):  # type: ignore[override]
        for _key, raw in self._scan():
            yield json.loads(raw)

    def update(self, other: Any = (), /, **kwargs: Any) -> None:  # type: ignore[override]
        pairs = dict(other, **kwargs)
        if not pairs:
            return
        with self._db.write() as conn:
            conn.executemany(
                "INSERT INTO kv (namespace, id, value) VALUES (?, ?, ?) "
                "ON CONFLICT (namespace, id) DO UPDATE SET value = excluded.value",
                [(self._namespace, key, _dumps(value)) for key, value in pairs.items()],
            )

    def clear(self) -> None:
        with self._db.write() as conn:
            conn.execute("DELETE FROM kv WHERE namespace = ?", (self._namespace,))

    def copy(self) -> dict[str, Any]:
        return dict(self.items())


@dataclass
class AecSqliteDocStatusStorage(_StoreMixin, JsonDocStatusStorage):
    """LightRAG's document register (``JsonDocStatusStorage``) over ``kv``."""

    def __post_init__(self) -> None:
        from lightrag.utils import validate_workspace

        validate_workspace(self.workspace)
        self._db = None
        self._data = None
        self._storage_lock = None
        self.storage_updated = None

    async def initialize(self) -> None:
        from lightrag.kg.shared_storage import get_namespace_lock, get_update_flag

        self._open_store()
        self._storage_lock = get_namespace_lock(self.namespace, workspace=self.workspace)
        self.storage_updated = await get_update_flag(self.namespace, workspace=self.workspace)
        self._data = _KVMapping(self._store(), self.namespace)

    async def index_done_callback(self) -> None:
        return None

    async def finalize(self) -> None:
        await _StoreMixin.finalize(self)

    async def drop(self) -> dict[str, str]:
        try:
            self._data.clear()
        except Exception as exc:  # noqa: BLE001
            return _result(exc)
        return _result(None)


# ───────────────────────────────── vectors ─────────────────────────────────


def _vec_table(namespace: str) -> str:
    return "vec_" + re.sub(r"[^0-9A-Za-z_]", "_", namespace)


_GENERATION_KEY = "generation"


def store_generation(conn: sqlite3.Connection) -> str | None:
    """Which emptying of the file this is: :func:`clear` gives it a new value."""
    row = conn.execute("SELECT value FROM meta WHERE key = ?", (_GENERATION_KEY,)).fetchone()
    return None if row is None else str(row[0])


def ensure_vector_table(
    conn: sqlite3.Connection, namespace: str, dim: int, generation: str | None | bool = False
) -> str:
    """The sqlite-vec table of ``namespace`` for ``dim``-wide vectors.

    ``generation`` is the one a storage saw when it opened the file (``False``: not
    checked). A storage that opened it before a rebuild emptied it (:func:`clear`)
    is refused instead of recreating the table at its own, previous model's width —
    the rebuild's new model would then be told it needs a new index (review T94).
    """
    if generation is not False and store_generation(conn) != generation:
        raise StoreWidthError(
            "индекс перестроен с другой моделью после запуска этого процесса: "
            "его векторы больше не подходят, нужен перезапуск"
        )
    table = _vec_table(namespace)
    key = f"vector_dim:{namespace}"
    row = conn.execute("SELECT value FROM meta WHERE key = ?", (key,)).fetchone()
    exists = conn.execute(
        "SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?", (table,)
    ).fetchone()
    if row is not None and exists and int(row[0]) == dim:
        return table
    if exists and conn.execute(f"SELECT 1 FROM {table} LIMIT 1").fetchone() is not None:
        raise StoreWidthError(
            f"векторы графа шириной {row[0] if row else '?'}, а модель даёт {dim}: "
            "нужен новый индекс"
        )
    conn.execute(f"DROP TABLE IF EXISTS {table}")
    conn.execute(
        f"CREATE VIRTUAL TABLE {table} USING vec0(embedding float[{int(dim)}] "
        "distance_metric=cosine)"
    )
    conn.execute(
        "INSERT INTO meta (key, value) VALUES (?, ?) "
        "ON CONFLICT (key) DO UPDATE SET value = excluded.value",
        (key, str(int(dim))),
    )
    return table


def _put_vectors(
    conn: sqlite3.Connection,
    namespace: str,
    table: str,
    records: list[tuple[str, dict[str, Any], int]],
    matrix: np.ndarray,
) -> None:
    """Insert or replace ``(id, meta, created_at)`` rows and their vectors."""
    for (identifier, meta, created_at), vector in zip(records, matrix, strict=True):
        rowid = conn.execute(
            "INSERT INTO vdb (namespace, id, src_id, tgt_id, created_at, data) "
            "VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT (namespace, id) DO UPDATE SET "
            "src_id = excluded.src_id, tgt_id = excluded.tgt_id, "
            "created_at = excluded.created_at, data = excluded.data RETURNING rowid",
            (
                namespace,
                identifier,
                meta.get("src_id"),
                meta.get("tgt_id"),
                created_at,
                _dumps(meta),
            ),
        ).fetchone()[0]
        conn.execute(f"DELETE FROM {table} WHERE rowid = ?", (rowid,))
        conn.execute(
            f"INSERT INTO {table} (rowid, embedding) VALUES (?, ?)",
            (rowid, np.asarray(vector, dtype=np.float32).tobytes()),
        )


@dataclass
class AecSqliteVectorStorage(_StoreMixin, BaseVectorStorage):
    """``NanoVectorDBStorage`` semantics on sqlite-vec: exact cosine search on disk."""

    def __post_init__(self) -> None:
        self._validate_embedding_func()
        self._db = None
        kwargs = self.global_config.get("vector_db_storage_cls_kwargs", {})
        threshold = kwargs.get("cosine_better_than_threshold")
        if threshold is None:
            raise ValueError(
                "cosine_better_than_threshold must be specified in vector_db_storage_cls_kwargs"
            )
        self.cosine_better_than_threshold = threshold
        self._max_batch_size = self.global_config["embedding_batch_num"]
        self._dim = int(self.embedding_func.embedding_dim)
        self._table = _vec_table(self.namespace)
        self._generation: str | None = None

    async def initialize(self) -> None:
        self._open_store()
        with self._store().write() as conn:
            self._generation = store_generation(conn)
            self._table = ensure_vector_table(conn, self.namespace, self._dim)

    def _record(self, identifier: str, raw: str, created_at: Any) -> dict[str, Any]:
        # NanoVectorDBStorage also answers with its own row keys; kept for parity.
        return {
            "__id__": identifier,
            "__created_at__": created_at,
            **json.loads(raw),
            "id": identifier,
            "created_at": created_at,
        }

    async def upsert(self, data: dict[str, dict[str, Any]]) -> None:
        if not data:
            return
        now = int(time.time())
        records = [
            (key, {k: v for k, v in value.items() if k in self.meta_fields}, now)
            for key, value in data.items()
        ]
        contents = [value["content"] for value in data.values()]
        import asyncio

        batches = [
            contents[start : start + self._max_batch_size]
            for start in range(0, len(contents), self._max_batch_size)
        ]
        answers = await asyncio.gather(
            *(self.embedding_func(batch, context="document") for batch in batches)
        )
        matrix = np.concatenate([np.asarray(answer, dtype=np.float32) for answer in answers])
        if len(matrix) != len(records):
            raise RuntimeError(f"векторов {len(matrix)}, а записей {len(records)}")
        with self._store().write() as conn:
            table = ensure_vector_table(conn, self.namespace, self._dim, self._generation)
            _put_vectors(conn, self.namespace, table, records, matrix)

    async def query(
        self, query: str, top_k: int, query_embedding: list[float] | None = None
    ) -> list[dict[str, Any]]:
        if query_embedding is None:
            from lightrag.constants import DEFAULT_QUERY_PRIORITY

            answer = await self.embedding_func(
                [query], context="query", _priority=DEFAULT_QUERY_PRIORITY
            )
            query_embedding = answer[0]
        blob = np.asarray(query_embedding, dtype=np.float32).tobytes()
        if top_k <= 0:
            return []
        with self._store().read() as conn:
            hits = conn.execute(
                f"SELECT rowid, distance FROM {self._table} WHERE embedding MATCH ? AND k = ? "
                "ORDER BY distance",
                (blob, min(int(top_k), _MAX_K)),
            ).fetchall()
            rows = {
                rowid: (identifier, raw, created_at)
                for rowid, identifier, raw, created_at in conn.execute(
                    "SELECT rowid, id, data, created_at FROM vdb "
                    "WHERE rowid IN (SELECT value FROM json_each(?))",
                    (json.dumps([rowid for rowid, _ in hits]),),
                )
            }
        results = []
        for rowid, distance in hits:
            similarity = 1.0 - float(distance)
            if similarity < self.cosine_better_than_threshold or rowid not in rows:
                continue
            identifier, raw, created_at = rows[rowid]
            results.append({**self._record(identifier, raw, created_at), "distance": similarity})
        return results

    async def get_by_id(self, id: str) -> dict[str, Any] | None:
        return (await self.get_by_ids([id]))[0]

    async def get_by_ids(self, ids: list[str]) -> list[dict[str, Any]]:
        if not ids:
            return []
        with self._store().read() as conn:
            found = {
                identifier: self._record(identifier, raw, created_at)
                for identifier, raw, created_at in conn.execute(
                    "SELECT id, data, created_at FROM vdb WHERE namespace = ? "
                    "AND id IN (SELECT value FROM json_each(?))",
                    (self.namespace, _ids_json(ids)),
                )
            }
        return [found.get(str(identifier)) for identifier in ids]

    async def get_vectors_by_ids(self, ids: list[str]) -> dict[str, list[float]]:
        if not ids:
            return {}
        with self._store().read() as conn:
            rows = conn.execute(
                f"SELECT d.id, v.embedding FROM vdb AS d JOIN {self._table} AS v "
                "ON v.rowid = d.rowid WHERE d.namespace = ? "
                "AND d.id IN (SELECT value FROM json_each(?))",
                (self.namespace, _ids_json(ids)),
            ).fetchall()
        return {
            identifier: np.frombuffer(blob, dtype=np.float32).tolist() for identifier, blob in rows
        }

    def _delete_where(self, clause: str, parameters: tuple) -> None:
        with self._store().write() as conn:
            rowids = [
                row[0]
                for row in conn.execute(
                    f"SELECT rowid FROM vdb WHERE namespace = ? AND ({clause})",
                    (self.namespace, *parameters),
                )
            ]
            if not rowids:
                return
            marks = json.dumps(rowids)
            conn.execute(
                f"DELETE FROM {self._table} WHERE rowid IN (SELECT value FROM json_each(?))",
                (marks,),
            )
            conn.execute(
                "DELETE FROM vdb WHERE rowid IN (SELECT value FROM json_each(?))", (marks,)
            )

    async def delete(self, ids: list[str]) -> None:
        if ids:
            self._delete_where("id IN (SELECT value FROM json_each(?))", (_ids_json(ids),))

    async def delete_entity(self, entity_name: str) -> None:
        from lightrag.utils import compute_mdhash_id

        self._delete_where("id = ?", (compute_mdhash_id(entity_name, prefix="ent-"),))

    async def delete_entity_relation(self, entity_name: str) -> None:
        self._delete_where("src_id = ? OR tgt_id = ?", (entity_name, entity_name))

    async def drop(self) -> dict[str, str]:
        try:
            with self._store().write() as conn:
                conn.execute(f"DELETE FROM {self._table}")
                conn.execute("DELETE FROM vdb WHERE namespace = ?", (self.namespace,))
        except Exception as exc:  # noqa: BLE001
            return _result(exc)
        return _result(None)


# ────────────────────────────────── graph ──────────────────────────────────


def _pair(source: str, target: str) -> tuple[str, str]:
    return (source, target) if source <= target else (target, source)


def _merge_nodes(
    conn: sqlite3.Connection, namespace: str, nodes: list[tuple[str, dict[str, Any]]]
) -> None:
    ids = [node_id for node_id, _ in nodes]
    stored = dict(
        conn.execute(
            "SELECT id, data FROM graph_nodes WHERE namespace = ? "
            "AND id IN (SELECT value FROM json_each(?))",
            (namespace, _ids_json(ids)),
        ).fetchall()
    )
    merged: dict[str, dict[str, Any]] = {}
    for node_id, data in nodes:
        base = merged.get(node_id)
        if base is None:
            base = json.loads(stored[node_id]) if node_id in stored else {}
        merged[node_id] = {**base, **data}
    conn.executemany(
        "INSERT INTO graph_nodes (namespace, id, data) VALUES (?, ?, ?) "
        "ON CONFLICT (namespace, id) DO UPDATE SET data = excluded.data",
        [(namespace, node_id, _dumps(data)) for node_id, data in merged.items()],
    )


def _merge_edges(
    conn: sqlite3.Connection, namespace: str, edges: list[tuple[str, str, dict[str, Any]]]
) -> None:
    ends = {node for source, target, _ in edges for node in (source, target)}
    conn.executemany(
        "INSERT OR IGNORE INTO graph_nodes (namespace, id, data) VALUES (?, ?, '{}')",
        [(namespace, node) for node in ends],
    )
    merged: dict[tuple[str, str], list] = {}
    for source, target, data in edges:
        key = _pair(source, target)
        entry = merged.get(key)
        if entry is None:
            row = conn.execute(
                "SELECT source, target, data FROM graph_edges WHERE namespace = ? AND a = ? "
                "AND b = ?",
                (namespace, *key),
            ).fetchone()
            entry = [row[0], row[1], json.loads(row[2])] if row else [source, target, {}]
            merged[key] = entry
        entry[2] = {**entry[2], **data}
    conn.executemany(
        "INSERT INTO graph_edges (namespace, a, b, source, target, data) "
        "VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT (namespace, a, b) DO UPDATE SET "
        "data = excluded.data",
        [
            (namespace, a, b, source, target, _dumps(data))
            for (a, b), (source, target, data) in merged.items()
        ],
    )


_DEGREE = (
    "(SELECT count(*) FROM graph_edges AS e WHERE e.namespace = n.namespace AND e.a = n.id)"
    " + (SELECT count(*) FROM graph_edges AS e WHERE e.namespace = n.namespace AND e.b = n.id)"
)


@dataclass
class AecSqliteGraphStorage(_StoreMixin, BaseGraphStorage):
    """``NetworkXStorage`` semantics in ``graph_nodes`` / ``graph_edges``."""

    def __post_init__(self) -> None:
        self._db = None

    # ── single reads ──

    async def has_node(self, node_id: str) -> bool:
        with self._store().read() as conn:
            return (
                conn.execute(
                    "SELECT 1 FROM graph_nodes WHERE namespace = ? AND id = ?",
                    (self.namespace, node_id),
                ).fetchone()
                is not None
            )

    async def has_edge(self, source_node_id: str, target_node_id: str) -> bool:
        return await self.get_edge(source_node_id, target_node_id) is not None

    async def node_degree(self, node_id: str) -> int:
        return (await self.node_degrees_batch([node_id]))[node_id]

    async def edge_degree(self, src_id: str, tgt_id: str) -> int:
        degrees = await self.node_degrees_batch([src_id, tgt_id])
        return degrees[src_id] + degrees[tgt_id]

    async def get_node(self, node_id: str) -> dict[str, str] | None:
        return (await self.get_nodes_batch([node_id])).get(node_id)

    async def get_edge(self, source_node_id: str, target_node_id: str) -> dict[str, str] | None:
        with self._store().read() as conn:
            row = conn.execute(
                "SELECT data FROM graph_edges WHERE namespace = ? AND a = ? AND b = ?",
                (self.namespace, *_pair(source_node_id, target_node_id)),
            ).fetchone()
        return json.loads(row[0]) if row else None

    async def get_node_edges(self, source_node_id: str) -> list[tuple[str, str]] | None:
        if not await self.has_node(source_node_id):
            return None
        return (await self.get_nodes_edges_batch([source_node_id]))[source_node_id]

    # ── batch reads ──

    async def get_nodes_batch(self, node_ids: list[str]) -> dict[str, dict]:
        if not node_ids:
            return {}
        with self._store().read() as conn:
            return {
                node_id: json.loads(raw)
                for node_id, raw in conn.execute(
                    "SELECT id, data FROM graph_nodes WHERE namespace = ? "
                    "AND id IN (SELECT value FROM json_each(?))",
                    (self.namespace, _ids_json(node_ids)),
                )
            }

    async def node_degrees_batch(self, node_ids: list[str]) -> dict[str, int]:
        degrees = dict.fromkeys(node_ids, 0)
        if not node_ids:
            return degrees
        with self._store().read() as conn:
            for node_id, degree in conn.execute(
                f"SELECT n.id, {_DEGREE} FROM graph_nodes AS n WHERE n.namespace = ? "
                "AND n.id IN (SELECT value FROM json_each(?))",
                (self.namespace, _ids_json(node_ids)),
            ):
                degrees[node_id] = int(degree)
        return degrees

    async def edge_degrees_batch(
        self, edge_pairs: list[tuple[str, str]]
    ) -> dict[tuple[str, str], int]:
        degrees = await self.node_degrees_batch(
            list({node for pair in edge_pairs for node in pair})
        )
        return {(src, tgt): degrees[src] + degrees[tgt] for src, tgt in edge_pairs}

    async def get_edges_batch(self, pairs: list[dict[str, str]]) -> dict[tuple[str, str], dict]:
        result: dict[tuple[str, str], dict] = {}
        with self._store().read() as conn:
            for pair in pairs:
                row = conn.execute(
                    "SELECT data FROM graph_edges WHERE namespace = ? AND a = ? AND b = ?",
                    (self.namespace, *_pair(pair["src"], pair["tgt"])),
                ).fetchone()
                if row is not None:
                    result[(pair["src"], pair["tgt"])] = json.loads(row[0])
        return result

    async def get_nodes_edges_batch(self, node_ids: list[str]) -> dict[str, list[tuple[str, str]]]:
        result: dict[str, list[tuple[str, str]]] = {node_id: [] for node_id in node_ids}
        if not node_ids:
            return result
        marks = _ids_json(node_ids)
        with self._store().read() as conn:
            rows = conn.execute(
                "SELECT a, b FROM graph_edges WHERE namespace = ? "
                "AND (a IN (SELECT value FROM json_each(?)) "
                "OR b IN (SELECT value FROM json_each(?)))",
                (self.namespace, marks, marks),
            ).fetchall()
        for a, b in rows:
            if a in result:
                result[a].append((a, b))
            if b in result and b != a:
                result[b].append((b, a))
        return result

    async def has_nodes_batch(self, node_ids: list[str]) -> set[str]:
        return set(await self.get_nodes_batch(node_ids))

    # ── writes ──

    async def upsert_node(self, node_id: str, node_data: dict[str, str]) -> None:
        await self.upsert_nodes_batch([(node_id, node_data)])

    async def upsert_nodes_batch(self, nodes: list[tuple[str, dict[str, str]]]) -> None:
        if nodes:
            with self._store().write() as conn:
                _merge_nodes(conn, self.namespace, nodes)

    async def upsert_edge(
        self, source_node_id: str, target_node_id: str, edge_data: dict[str, str]
    ) -> None:
        await self.upsert_edges_batch([(source_node_id, target_node_id, edge_data)])

    async def upsert_edges_batch(self, edges: list[tuple[str, str, dict[str, str]]]) -> None:
        if edges:
            with self._store().write() as conn:
                _merge_edges(conn, self.namespace, edges)

    async def delete_node(self, node_id: str) -> None:
        await self.remove_nodes([node_id])

    async def remove_nodes(self, nodes: list[str]) -> None:
        if not nodes:
            return
        marks = _ids_json(nodes)
        with self._store().write() as conn:
            conn.execute(
                "DELETE FROM graph_edges WHERE namespace = ? "
                "AND (a IN (SELECT value FROM json_each(?)) "
                "OR b IN (SELECT value FROM json_each(?)))",
                (self.namespace, marks, marks),
            )
            conn.execute(
                "DELETE FROM graph_nodes WHERE namespace = ? "
                "AND id IN (SELECT value FROM json_each(?))",
                (self.namespace, marks),
            )

    async def remove_edges(self, edges: list[tuple[str, str]]) -> None:
        if not edges:
            return
        with self._store().write() as conn:
            conn.executemany(
                "DELETE FROM graph_edges WHERE namespace = ? AND a = ? AND b = ?",
                [(self.namespace, *_pair(source, target)) for source, target in edges],
            )

    # ── whole-graph reads ──

    async def get_all_labels(self) -> list[str]:
        with self._store().read() as conn:
            return [
                row[0]
                for row in conn.execute(
                    "SELECT id FROM graph_nodes WHERE namespace = ? ORDER BY id", (self.namespace,)
                )
            ]

    def _ranked(self, conn: sqlite3.Connection, limit: int) -> list[tuple[str, int]]:
        """Nodes by degree, highest first, ties by label (code point order:
        SQLite compares UTF-8 bytes, which is the same order)."""
        return [
            (node_id, int(degree))
            for node_id, degree in conn.execute(
                f"SELECT n.id, {_DEGREE} AS degree FROM graph_nodes AS n WHERE n.namespace = ? "
                "ORDER BY degree DESC, n.id LIMIT ?",
                (self.namespace, int(limit)),
            )
        ]

    async def get_popular_labels(self, limit: int = 300) -> list[str]:
        with self._store().read() as conn:
            return [node_id for node_id, _ in self._ranked(conn, limit)]

    async def search_labels(self, query: str, limit: int = 50) -> list[str]:
        # NetworkXStorage's scoring. In Python, not SQL: SQLite's lower() knows
        # only ASCII, and these labels are Russian.
        needle = query.lower().strip()
        if not needle:
            return []
        matches = []
        for label in await self.get_all_labels():
            lowered = label.lower()
            if needle not in lowered:
                continue
            if lowered == needle:
                score = 1000
            elif lowered.startswith(needle):
                score = 500
            else:
                score = 100 - len(label)
                if f" {needle}" in lowered or f"_{needle}" in lowered:
                    score += 50
            matches.append((label, score))
        matches.sort(key=lambda match: (-match[1], match[0]))
        return [label for label, _ in matches[:limit]]

    async def _neighbours(self, conn: sqlite3.Connection, node_id: str) -> list[str]:
        return [
            row[0]
            for row in conn.execute(
                "SELECT b FROM graph_edges WHERE namespace = ? AND a = ? "
                "UNION ALL SELECT a FROM graph_edges WHERE namespace = ? AND b = ? AND a != b",
                (self.namespace, node_id, self.namespace, node_id),
            )
        ]

    async def get_knowledge_graph(
        self, node_label: str, max_depth: int = 3, max_nodes: int | None = None
    ):
        """``NetworkXStorage.get_knowledge_graph``, step for step, on SQL."""
        from collections import deque

        from lightrag.types import KnowledgeGraph, KnowledgeGraphEdge, KnowledgeGraphNode

        cap = self.global_config.get("max_graph_nodes", 1000)
        max_nodes = cap if max_nodes is None else min(max_nodes, cap)
        result = KnowledgeGraph()
        with self._store().read() as conn:
            if node_label == "*":
                total = conn.execute(
                    "SELECT count(*) FROM graph_nodes WHERE namespace = ?", (self.namespace,)
                ).fetchone()[0]
                picked = [node_id for node_id, _ in self._ranked(conn, max_nodes)]
                result.is_truncated = total > max_nodes
            else:
                if not await self.has_node(node_label):
                    return KnowledgeGraph()
                picked = []
                visited: set[str] = set()
                start = (await self.node_degrees_batch([node_label]))[node_label]
                queue = deque([(node_label, 0, start)])
                unexplored = False
                unprocessed_level = False
                while queue and len(picked) < max_nodes:
                    depth_now = queue[0][1]
                    level = []
                    while queue and queue[0][1] == depth_now:
                        level.append(queue.popleft())
                    level.sort(key=lambda item: (-item[2], str(item[0])))
                    for position, (node, depth, _degree) in enumerate(level):
                        if node not in visited:
                            visited.add(node)
                            picked.append(node)
                            fresh = [
                                n for n in await self._neighbours(conn, node) if n not in visited
                            ]
                            if depth < max_depth:
                                degrees = await self.node_degrees_batch(fresh)
                                queue.extend((n, depth + 1, degrees[n]) for n in fresh)
                            elif fresh:
                                unexplored = True
                        if len(picked) >= max_nodes:
                            if any(n not in visited for n, _, _ in level[position + 1 :]):
                                unprocessed_level = True
                            break
                in_queue = any(n not in visited for n, _, _ in queue)
                result.is_truncated = len(picked) >= max_nodes and (
                    in_queue or unprocessed_level or unexplored
                )

            marks = _ids_json(picked)
            nodes = dict(
                conn.execute(
                    "SELECT id, data FROM graph_nodes WHERE namespace = ? "
                    "AND id IN (SELECT value FROM json_each(?))",
                    (self.namespace, marks),
                ).fetchall()
            )
            edges = conn.execute(
                "SELECT a, b, data FROM graph_edges WHERE namespace = ? "
                "AND a IN (SELECT value FROM json_each(?)) "
                "AND b IN (SELECT value FROM json_each(?))",
                (self.namespace, marks, marks),
            ).fetchall()

        for node_id in picked:
            result.nodes.append(
                KnowledgeGraphNode(
                    id=node_id, labels=[node_id], properties=json.loads(nodes.get(node_id, "{}"))
                )
            )
        for a, b, raw in edges:
            result.edges.append(
                KnowledgeGraphEdge(
                    id=f"{a}-{b}", type="DIRECTED", source=a, target=b, properties=json.loads(raw)
                )
            )
        return result

    async def get_all_nodes(self) -> list[dict]:
        with self._store().read() as conn:
            return [
                {**json.loads(raw), "id": node_id}
                for node_id, raw in conn.execute(
                    "SELECT id, data FROM graph_nodes WHERE namespace = ?", (self.namespace,)
                )
            ]

    async def get_all_edges(self) -> list[dict]:
        with self._store().read() as conn:
            return [
                {**json.loads(raw), "source": source, "target": target}
                for source, target, raw in conn.execute(
                    "SELECT source, target, data FROM graph_edges WHERE namespace = ?",
                    (self.namespace,),
                )
            ]

    async def drop(self) -> dict[str, str]:
        try:
            with self._store().write() as conn:
                conn.execute("DELETE FROM graph_edges WHERE namespace = ?", (self.namespace,))
                conn.execute("DELETE FROM graph_nodes WHERE namespace = ?", (self.namespace,))
        except Exception as exc:  # noqa: BLE001
            return _result(exc)
        return _result(None)


# ─────────────────────────────── registration ───────────────────────────────

_REGISTRATION = {
    "KV_STORAGE": KV_STORAGE,
    "VECTOR_STORAGE": VECTOR_STORAGE,
    "GRAPH_STORAGE": GRAPH_STORAGE,
    "DOC_STATUS_STORAGE": DOC_STATUS_STORAGE,
}


def register() -> dict[str, str]:
    """Put our storages into LightRAG's registry; returns the ``LightRAG(...)``
    keyword arguments that select them. Idempotent."""
    from lightrag.kg import STORAGE_ENV_REQUIREMENTS, STORAGE_IMPLEMENTATIONS, STORAGES

    for storage_type, name in _REGISTRATION.items():
        implementations = STORAGE_IMPLEMENTATIONS[storage_type]["implementations"]
        if name not in implementations:
            implementations.append(name)
        STORAGES[name] = __name__
        STORAGE_ENV_REQUIREMENTS.setdefault(name, [])
    return {
        "kv_storage": KV_STORAGE,
        "vector_storage": VECTOR_STORAGE,
        "graph_storage": GRAPH_STORAGE,
        "doc_status_storage": DOC_STATUS_STORAGE,
    }


# ──────────────────────── the move from LightRAG's files ────────────────────────

GRAPH_NAMESPACE = "chunk_entity_relation"
_IMPORTED = "imported_from_files"
# The workspace folders the move carried (review of stage 5): only these are retired.
_CARRIED = "carried_folders"
# The files LightRAG 1.5.7 keeps with its default storages (JSON KV,
# NanoVectorDB, NetworkX). Only files of these names are ever removed.
LEGACY_FILES = ("kv_store_*.json", "vdb_*.json", "graph_*.graphml")
_KEEP_ALL = ("llm_response_cache", "entity_chunks", "relation_chunks")
_BY_DOCUMENT = ("full_docs", "full_entities", "full_relations")


def legacy_dirs(working_dir: Path, workspace: str) -> list[Path]:
    """Folders holding LightRAG's files: the vault's own workspace first, then
    the others (a moved vault has another workspace name), newest first."""
    if not working_dir.is_dir():
        return []
    own = working_dir / workspace
    others = sorted(
        (p for p in working_dir.iterdir() if p.is_dir() and p != own),
        key=lambda p: -p.stat().st_mtime,
    )
    return [p for p in [own, *others] if any(p.glob(pattern) for pattern in LEGACY_FILES)]


def imported(working_dir: Path) -> bool:
    path = store_path(working_dir)
    if not path.is_file():
        return False
    database = _acquire(str(path))
    try:
        with database.read() as conn:
            return (
                conn.execute("SELECT 1 FROM meta WHERE key = ?", (_IMPORTED,)).fetchone()
                is not None
            )
    finally:
        _release(database)


class LegacyMoveError(RuntimeError):
    """A file of LightRAG's could not be carried over; nothing was moved."""


_FAILED = "import_failed"


def _load_json(path: Path, problems: list[str]) -> dict[str, Any]:
    """A LightRAG JSON file, ``{}`` when there is none. A file that exists and
    cannot be read is a problem: its content would be lost with the files."""
    if not path.is_file():
        return {}
    try:
        value = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, ValueError) as exc:
        problems.append(f"{path.name}: {exc}")
        return {}
    if not isinstance(value, dict):
        problems.append(f"{path.name}: не словарь")
        return {}
    return value


def _nano_records(path: Path, dim: int, problems: list[str], keep: Any = None):
    """``(id, meta, created_at)`` rows and their float32 vectors from a
    NanoVectorDB file, only the ids ``keep`` accepts."""
    empty = ([], np.zeros((0, dim), dtype=np.float32))
    stored = _load_json(path, problems)
    records = stored.get("data") or []
    if not records:
        return empty
    if int(stored.get("embedding_dim") or 0) != dim:
        problems.append(f"{path.name}: векторы шириной {stored.get('embedding_dim')}, а не {dim}")
        return empty
    matrix = None
    if stored.get("matrix"):
        flat = np.frombuffer(base64.b64decode(stored.pop("matrix")), dtype=np.float32)
        if flat.size == len(records) * dim:
            matrix = flat.reshape(len(records), dim)
    rows, vectors = [], []
    for position, record in enumerate(records):
        identifier = str(record.get("__id__", ""))
        if not identifier or (keep is not None and not keep(identifier)):
            continue
        if matrix is not None:
            vector = matrix[position]
        elif record.get("vector"):
            vector = np.frombuffer(
                zlib.decompress(base64.b64decode(record["vector"])), dtype=np.float16
            ).astype(np.float32)
        else:
            problems.append(f"{path.name}: у записи {identifier} нет вектора")
            continue
        meta = {k: v for k, v in record.items() if not k.startswith("__") and k != "vector"}
        rows.append((identifier, meta, int(record.get("__created_at__") or 0)))
        vectors.append(vector)
    if not rows:
        return empty
    return rows, np.stack(vectors).astype(np.float32)


def _files_stamp(folders: list[Path]) -> str:
    """Size and time of every LightRAG file: a failed move is tried again only
    when one of them changed, not on every open."""
    parts = []
    for folder in folders:
        for pattern in LEGACY_FILES:
            for path in sorted(folder.glob(pattern)):
                stat = path.stat()
                parts.append(f"{folder.name}/{path.name}:{stat.st_size}:{int(stat.st_mtime)}")
    return "|".join(parts)


def _carry_folder(
    conn: sqlite3.Connection,
    folder: Path,
    dim: int,
    graph_doc_ids: set[str],
    report: dict[str, Any],
    problems: list[str],
) -> None:
    import networkx as nx

    from aec_rag.lightrag_bridge import SKIP_KG

    status = _load_json(folder / "kv_store_doc_status.json", problems)
    carried = {
        doc_id
        for doc_id, record in status.items()
        if doc_id in graph_doc_ids
        or (
            isinstance(record, dict)
            and "process_options" in (record.get("metadata") or {})
            and record["metadata"]["process_options"] != SKIP_KG
        )
    }
    report["documents"] += len(carried)

    def put(namespace: str, rows: dict[str, Any]) -> None:
        conn.executemany(
            "INSERT OR REPLACE INTO kv (namespace, id, value) VALUES (?, ?, ?)",
            [(namespace, key, _dumps(value)) for key, value in rows.items()],
        )

    put("doc_status", {k: v for k, v in status.items() if k in carried})
    del status
    for namespace in _BY_DOCUMENT:
        rows = _load_json(folder / f"kv_store_{namespace}.json", problems)
        put(namespace, {k: v for k, v in rows.items() if k in carried})
    chunk_keys: set[str] = set()
    if carried:
        chunks = _load_json(folder / "kv_store_text_chunks.json", problems)
        kept = {
            k: v
            for k, v in chunks.items()
            if isinstance(v, dict) and v.get("full_doc_id") in carried
        }
        chunk_keys = set(kept)
        put("text_chunks", kept)
        del chunks
    for namespace in _KEEP_ALL:
        put(namespace, _load_json(folder / f"kv_store_{namespace}.json", problems))

    for namespace, keep in (
        ("entities", None),
        ("relationships", None),
        ("chunks", chunk_keys.__contains__),
    ):
        if namespace == "chunks" and not chunk_keys:
            continue
        rows, matrix = _nano_records(folder / f"vdb_{namespace}.json", dim, problems, keep)
        if rows:
            table = ensure_vector_table(conn, namespace, dim)
            _put_vectors(conn, namespace, table, rows, matrix)
        report[f"vectors_{namespace}"] = report.get(f"vectors_{namespace}", 0) + len(rows)

    graph_path = folder / f"graph_{GRAPH_NAMESPACE}.graphml"
    if graph_path.is_file():
        try:
            graph = nx.read_graphml(graph_path)
        except Exception as exc:  # noqa: BLE001 — any parse error is a problem, not a crash
            problems.append(f"{graph_path.name}: {exc}")
            return
        _merge_nodes(conn, GRAPH_NAMESPACE, [(str(n), dict(d)) for n, d in graph.nodes(data=True)])
        _merge_edges(
            conn,
            GRAPH_NAMESPACE,
            [(str(u), str(v), dict(d)) for u, v, d in graph.edges(data=True)],
        )
        report["nodes"] += graph.number_of_nodes()
        report["edges"] += graph.number_of_edges()


def import_files(
    working_dir: Path | str, workspace: str, dim: int, graph_doc_ids: set[str]
) -> dict[str, Any]:
    """Carry LightRAG's files into ``lightrag.db`` once. Never calls a model.

    Only documents of the knowledge graph are carried: ``graph_doc_ids`` (the
    ones ``index.db`` lists in ``graph_documents``) and any the register says
    were indexed with extraction. Version 0.1 put every document into LightRAG
    for level 1 (``process_options`` ``"!"``); level 1 lives in ``index.db``
    now, so those records are left behind with the files.

    Every workspace folder is carried, the oldest first and the vault's own
    last, so a vault moved in 0.1 (another workspace name) keeps the graph it
    built at its old path.

    All or nothing, in one transaction: a file that exists and cannot be read,
    or holds vectors of another width, raises :class:`LegacyMoveError` and
    nothing is moved — the files still hold that data. The failure is recorded,
    and the move is tried again only once the files change. The files stay;
    :func:`retire_files` removes them once the caller has taken from them what
    it needs (level 1 reads ``vdb_chunks.json``).
    """
    working_dir = Path(working_dir)
    if imported(working_dir):
        return {"imported": False}
    folders = list(reversed(legacy_dirs(working_dir, workspace)))
    stamp = _files_stamp(folders)
    working_dir.mkdir(parents=True, exist_ok=True)
    database = _acquire(str(store_path(working_dir)))
    try:
        with database.read() as conn:
            failed = conn.execute("SELECT value FROM meta WHERE key = ?", (_FAILED,)).fetchone()
        if failed is not None:
            recorded = json.loads(failed[0])
            if recorded.get("stamp") == stamp:
                raise LegacyMoveError(recorded["message"])
        problems: list[str] = []
        try:
            with database.write() as conn:
                if conn.execute("SELECT 1 FROM meta WHERE key = ?", (_IMPORTED,)).fetchone():
                    return {"imported": False}
                report: dict[str, Any] = {
                    "imported": True,
                    "documents": 0,
                    "nodes": 0,
                    "edges": 0,
                    "folders": len(folders),
                }
                for folder in folders:
                    _carry_folder(conn, folder, dim, graph_doc_ids, report, problems)
                if problems:
                    raise LegacyMoveError(
                        "граф прежнего формата не перенесён, файлы LightRAG оставлены: "
                        + "; ".join(problems)
                    )
                conn.execute("DELETE FROM meta WHERE key = ?", (_FAILED,))
                conn.execute(
                    "INSERT INTO meta (key, value) VALUES (?, ?)",
                    (_IMPORTED, time.strftime("%Y-%m-%dT%H:%M:%S")),
                )
                conn.execute(
                    "INSERT OR REPLACE INTO meta (key, value) VALUES (?, ?)",
                    (_CARRIED, _dumps([folder.name for folder in folders])),
                )
                return report
        except LegacyMoveError as exc:
            with database.write() as conn:
                conn.execute(
                    "INSERT OR REPLACE INTO meta (key, value) VALUES (?, ?)",
                    (_FAILED, _dumps({"stamp": stamp, "message": str(exc)})),
                )
            raise
    finally:
        _release(database)


def _carried_names(working_dir: Path) -> set[str] | None:
    """Names of the workspace folders the move carried; ``None`` for a move recorded
    before the list was kept (every folder found then counts, as it did)."""
    database = _acquire(str(store_path(working_dir)))
    try:
        with database.read() as conn:
            row = conn.execute("SELECT value FROM meta WHERE key = ?", (_CARRIED,)).fetchone()
    finally:
        _release(database)
    return None if row is None else set(json.loads(row[0]))


def retire_files(working_dir: Path | str, workspace: str) -> int:
    """Remove LightRAG's files once their content is in ``lightrag.db``.
    Only files of LightRAG's own names, in the workspace folders that were
    carried; anything else in the folder is not ours. Returns how many went."""
    working_dir = Path(working_dir)
    if not imported(working_dir):
        return 0
    carried = _carried_names(working_dir)
    removed = 0
    for folder in legacy_dirs(working_dir, workspace):
        # A folder that appeared after the move was not carried: its files stay.
        if carried is not None and folder.name not in carried:
            continue
        for pattern in LEGACY_FILES:
            for path in folder.glob(pattern):
                if path.is_file():
                    path.unlink(missing_ok=True)
                    removed += 1
    return removed


def clear(working_dir: Path | str) -> None:
    """Empty ``lightrag.db`` for a rebuild with another model.

    Emptied, not deleted: a running server may hold the file open, and Windows
    refuses to delete an open file. The vector tables keep their width until
    the next writer of another width recreates them (:func:`ensure_vector_table`).
    A new generation is stamped, so a server still on the previous model cannot
    write its vectors into the emptied file (review T94).
    """
    path = store_path(working_dir)
    if not path.is_file():
        return
    database = _acquire(str(path))
    try:
        with database.write() as conn:
            for (table,) in conn.execute(
                "SELECT name FROM sqlite_master WHERE type = 'table' AND name LIKE 'vec\\_%' "
                "ESCAPE '\\' AND sql LIKE 'CREATE VIRTUAL TABLE%'"
            ).fetchall():
                conn.execute(f"DELETE FROM {table}")
            for table in ("kv", "vdb", "graph_nodes", "graph_edges"):
                conn.execute(f"DELETE FROM {table}")
            conn.execute("DELETE FROM meta WHERE key LIKE 'vector_dim:%'")
            conn.execute(
                "INSERT INTO meta (key, value) VALUES (?, ?) "
                "ON CONFLICT (key) DO UPDATE SET value = excluded.value",
                (_GENERATION_KEY, uuid.uuid4().hex),
            )
    finally:
        _release(database)


def read_graph(working_dir: Path | str, workspace: str):
    """The knowledge graph as a ``networkx.Graph``, for the graph picture
    (``graph_export``), or ``None`` when there is none.

    The picture ranks every entity by degree and ties every one to its
    documents, so it reads the whole graph — on the person's request to see
    it, and only for as long as the picture is drawn. Opening a project or
    asking a question never does. Before the move, LightRAG's own file is read
    instead, without moving anything: drawing must not write.
    """
    import networkx as nx

    working_dir = Path(working_dir)
    legacy = [
        folder / f"graph_{GRAPH_NAMESPACE}.graphml"
        for folder in legacy_dirs(working_dir, workspace)
    ]
    legacy = [path for path in legacy if path.is_file()]
    if store_path(working_dir).is_file() and (imported(working_dir) or not legacy):
        database = _acquire(str(store_path(working_dir)))
        try:
            graph = nx.Graph()
            with database.read() as conn:
                for node_id, raw in conn.execute(
                    "SELECT id, data FROM graph_nodes WHERE namespace = ?", (GRAPH_NAMESPACE,)
                ):
                    graph.add_node(node_id, **json.loads(raw))
                for source, target, raw in conn.execute(
                    "SELECT source, target, data FROM graph_edges WHERE namespace = ?",
                    (GRAPH_NAMESPACE,),
                ):
                    graph.add_edge(source, target, **json.loads(raw))
            return graph
        finally:
            _release(database)
    return nx.read_graphml(legacy[0]) if legacy else None
