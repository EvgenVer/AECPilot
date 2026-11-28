"""Level-1 vectors in ``index.db`` (task T93, decision 0026).

A chunk's vector lives in the same database as its text and locator, in a
sqlite-vec ``vec0`` table keyed by the chunk's rowid (``chunks.id``). Nothing is
loaded at open: a query reads the vectors from disk and SQLite keeps only its
page cache. Before this, LightRAG's NanoVectorDB read every vector of the
project into memory when the index opened — about 16 MiB per thousand chunks,
measured in T92 (`eval/reports/index-on-disk.md`).

The vector dies with its chunk by a trigger, so every path that deletes chunks
(re-ingest, prune, exclude) keeps the two tables in step without knowing about
vectors. The trigger fires inside SQLite and needs the extension, which is why
:func:`aec_rag.db.open_index` loads it on every connection.

The width of the vectors is not known until the embedding model answers, so the
table is created on the first write and the width recorded next to it; a model
of another width means a new index (``drop_vectors``), never a mixed one.
"""

from __future__ import annotations

import sqlite3
from collections.abc import Sequence
from typing import Any

import numpy as np

TABLE = "chunk_vectors"

# LightRAG's own cut (``DEFAULT_COSINE_THRESHOLD``): a chunk less similar than
# this was never returned by the vector half, and keeping the same cut keeps the
# search the agent gets the same.
MIN_SIMILARITY = 0.2

# sqlite-vec refuses a k-nearest query above this (measured: «k value in knn
# query too large, provided 4097 and the limit is 4096»).
MAX_K = 4096


class VectorWidthError(ValueError):
    """The query vector is not as wide as the index's: another model built it."""


def load_extension(conn: sqlite3.Connection) -> None:
    """Load sqlite-vec into ``conn`` (the ``vec0`` module and its functions)."""
    import sqlite_vec

    conn.enable_load_extension(True)
    try:
        sqlite_vec.load(conn)
    finally:
        conn.enable_load_extension(False)


def vector_dim(conn: sqlite3.Connection) -> int | None:
    # `index_meta` is part of the schema (`db._SCHEMA`): reading it never writes.
    row = conn.execute("SELECT value FROM index_meta WHERE key = 'vector_dim'").fetchone()
    return int(row[0]) if row else None


def ensure_table(conn: sqlite3.Connection, dim: int) -> None:
    """Create the vector table for ``dim``-wide vectors; refuse another width."""
    known = vector_dim(conn)
    if known is not None:
        if known != dim:
            raise VectorWidthError(
                f"векторы индекса шириной {known}, а модель даёт {dim}: нужен новый индекс"
            )
        return
    with conn:
        conn.execute(
            f"CREATE VIRTUAL TABLE IF NOT EXISTS {TABLE} "
            f"USING vec0(embedding float[{int(dim)}] distance_metric=cosine)"
        )
        conn.execute(
            f"CREATE TRIGGER IF NOT EXISTS chunks_drop_vector AFTER DELETE ON chunks "
            f"BEGIN DELETE FROM {TABLE} WHERE rowid = old.id; END"
        )
        conn.execute(
            "INSERT INTO index_meta (key, value) VALUES ('vector_dim', ?)", (str(int(dim)),)
        )


def drop_vectors(conn: sqlite3.Connection) -> None:
    """Forget every vector and the width — the index is rebuilt for another model."""
    with conn:
        conn.execute("DROP TRIGGER IF EXISTS chunks_drop_vector")
        conn.execute(f"DROP TABLE IF EXISTS {TABLE}")
        conn.execute("DELETE FROM index_meta WHERE key = 'vector_dim'")


def _blob(vector: Any) -> bytes:
    return np.asarray(vector, dtype=np.float32).tobytes()


def store_vectors(conn: sqlite3.Connection, rowids: Sequence[int], vectors: Any) -> None:
    """Put the vectors of chunks ``rowids`` (replacing any they had). One transaction."""
    matrix = np.asarray(vectors, dtype=np.float32)
    if len(rowids) != len(matrix):
        raise ValueError(f"векторов {len(matrix)}, а фрагментов {len(rowids)}")
    if not len(rowids):
        return
    ensure_table(conn, int(matrix.shape[1]))
    with conn:
        placeholders = ",".join("?" for _ in rowids)
        conn.execute(f"DELETE FROM {TABLE} WHERE rowid IN ({placeholders})", list(rowids))
        conn.executemany(
            f"INSERT INTO {TABLE} (rowid, embedding) VALUES (?, ?)",
            [(int(rowid), _blob(row)) for rowid, row in zip(rowids, matrix, strict=True)],
        )


def missing(conn: sqlite3.Connection) -> list[tuple[int, str]]:
    """Chunks of ingested files without a vector: ``(rowid, text)``, in rowid order.

    Only files the index counts as consumed (``ingested_files``): a file that
    failed or is waiting is re-read by the next run anyway, and its chunks would
    be replaced, so embedding them now would pay for nothing. Such a gap appears
    when a process ended between a file's rows and its vectors, or a rebuild for
    another model was stopped — ``ingest`` fills it at the start of every run.
    """
    absent = "" if vector_dim(conn) is None else f" AND c.id NOT IN (SELECT rowid FROM {TABLE})"
    # Consumed at the content that is on disk now: a file that changed since is
    # re-read by the run, and its chunks replaced.
    return [
        (int(rowid), text)
        for rowid, text in conn.execute(
            "SELECT c.id, c.text FROM chunks AS c "
            "JOIN ingested_files AS i ON i.source_id = c.source_id AND i.rel_path = c.rel_path "
            "JOIN files AS f ON f.source_id = c.source_id AND f.rel_path = c.rel_path "
            "AND f.sha256 = i.sha256 AND f.status NOT IN ('deleted', 'detached')"
            f" WHERE 1 = 1{absent} ORDER BY c.id"
        )
    ]


def count(conn: sqlite3.Connection) -> int:
    if vector_dim(conn) is None:
        return 0
    return conn.execute(f"SELECT count(*) FROM {TABLE}").fetchone()[0]


def nearest(conn: sqlite3.Connection, vector: Any, k: int) -> list[tuple[int, float]]:
    """The ``k`` chunks closest to ``vector``: ``(rowid, cosine similarity)``, best first.

    Exact search (a full scan of the table on disk). Ceiling, from decision 0026:
    about 0.15 s at 50 000 chunks, linear beyond.
    """
    dim = vector_dim(conn)
    if k <= 0 or dim is None:
        return []
    blob = _blob(vector)
    if len(blob) != dim * 4:
        # A server that kept the previous model across a rebuild for another
        # one: comparing vectors of two models would answer with noise.
        raise VectorWidthError(
            f"вопрос переведён в вектор шириной {len(blob) // 4}, а индекс построен векторами "
            f"шириной {dim}: модель эмбеддингов сменилась — перезапустите сеанс"
        )
    rows = conn.execute(
        f"SELECT rowid, distance FROM {TABLE} WHERE embedding MATCH ? AND k = ? ORDER BY distance",
        (blob, min(int(k), MAX_K)),
    ).fetchall()
    hits = [(int(rowid), 1.0 - float(distance)) for rowid, distance in rows]
    return [(rowid, similarity) for rowid, similarity in hits if similarity >= MIN_SIMILARITY]


# How many texts go to the embedding model in one call, and how many calls are
# in flight at once — the numbers LightRAG used for these same chunks
# (`embedding_batch_num=8`, `embedding_func_max_async=2` in `rag_index`), chosen
# there against a provider's rate limit.
EMBED_BATCH = 8
EMBED_CONCURRENCY = 2


def chunk_rows(conn: sqlite3.Connection, chunk_ids: Sequence[str]) -> list[tuple[int, str, str]]:
    """``(rowid, chunk_id, text)`` of the chunks ``chunk_ids``, in that order."""
    if not chunk_ids:
        return []
    placeholders = ",".join("?" for _ in chunk_ids)
    found = {
        row[1]: (int(row[0]), row[1], row[2])
        for row in conn.execute(
            f"SELECT id, chunk_id, text FROM chunks WHERE chunk_id IN ({placeholders})",
            list(chunk_ids),
        )
    }
    return [found[identifier] for identifier in chunk_ids if identifier in found]


def file_vectors(conn: sqlite3.Connection, source_id: str, rel_path: str) -> dict[str, bytes]:
    """A file's stored vectors by chunk id — read before its chunks are replaced,
    so an unchanged chunk keeps its vector instead of paying for it again."""
    if vector_dim(conn) is None:
        return {}
    return {
        identifier: bytes(blob)
        for identifier, blob in conn.execute(
            f"SELECT c.chunk_id, v.embedding FROM chunks AS c JOIN {TABLE} AS v "
            "ON v.rowid = c.id WHERE c.source_id = ? AND c.rel_path = ?",
            (source_id, rel_path),
        )
    }


async def embed_rows(
    conn: sqlite3.Connection,
    embed: Any,
    rows: Sequence[tuple[int, str]],
    *,
    on_batch: Any = None,
    should_stop: Any = None,
) -> bool:
    """Embed ``(rowid, text)`` rows and store their vectors, batch by batch.

    Each batch is stored as soon as it is back, so a stopped or failed run keeps
    what it paid for. Returns ``False`` when ``should_stop`` ended it early.
    """
    import asyncio

    batches = [rows[start : start + EMBED_BATCH] for start in range(0, len(rows), EMBED_BATCH)]
    done = 0
    for start in range(0, len(batches), EMBED_CONCURRENCY):
        if should_stop is not None and should_stop():
            return False
        group = batches[start : start + EMBED_CONCURRENCY]
        answers = await asyncio.gather(*(embed([text for _, text in batch]) for batch in group))
        for batch, matrix in zip(group, answers, strict=True):
            store_vectors(conn, [rowid for rowid, _ in batch], matrix)
            done += len(batch)
        if on_batch is not None:
            on_batch(done, len(rows))
    return True


async def embed_chunks(
    conn: sqlite3.Connection,
    embed: Any,
    chunk_ids: Sequence[str],
    reuse: dict[str, bytes] | None = None,
) -> int:
    """Give the chunks ``chunk_ids`` their vectors: a reused one where the same
    chunk had one before, a new one otherwise. Returns how many were embedded."""
    rows = chunk_rows(conn, chunk_ids)
    reuse = reuse or {}
    kept = [(rowid, reuse[identifier]) for rowid, identifier, _ in rows if identifier in reuse]
    if kept:
        store_vectors(
            conn,
            [rowid for rowid, _ in kept],
            np.stack([np.frombuffer(blob, dtype=np.float32) for _, blob in kept]),
        )
    fresh = [(rowid, text) for rowid, identifier, text in rows if identifier not in reuse]
    await embed_rows(conn, embed, fresh)
    return len(fresh)
