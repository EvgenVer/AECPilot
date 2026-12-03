"""The index's format number and the one-time move to the current one (task T93).

``project.json`` carries ``index_format``. A project without it was indexed by
version 0.1, whose level-1 vectors live in LightRAG's NanoVectorDB file
(``vdb_chunks.json``), read whole into memory on every open. Format 2 keeps them
in ``index.db`` (:mod:`aec_rag.vectors`), decision 0026.

The move never calls a model. The 0.1 vector file holds every chunk's vector at
full precision, keyed by our own chunk ids, so the vectors are carried over one
for one — no OCR, no embedding. A chunk the file does not hold (the file is
unreadable, or was built for another width) is left without a vector, and the
next ingest computes it from the text ``index.db`` already has
(``ingest`` fills every gap at its start, with progress).

Format 3 (task T94) keeps LightRAG's own storages — the knowledge graph — in
``lightrag.db`` (:mod:`aec_rag.lightrag_storage`) instead of its JSON, NanoVectorDB
and graphml files. The graph's documents are carried over with their entities,
relations and vectors; what 0.1 put into LightRAG only for level 1 is left
behind, and the files are removed.

The number is written only when every chunk of an ingested file has its vector
and the graph is carried: until then the move is tried again by the next search
or run.
"""

from __future__ import annotations

import base64
import json
import logging
import sqlite3
from pathlib import Path
from typing import Any

import numpy as np

from aec_rag.vectors import missing, store_vectors

INDEX_FORMAT = 3
_KEY = "index_format"
_CARRY_BATCH = 1000

_log = logging.getLogger(__name__)


def read_format(project_json: Path | str) -> int:
    path = Path(project_json)
    if not path.is_file():
        return INDEX_FORMAT
    data = json.loads(path.read_text(encoding="utf-8"))
    value = data.get(_KEY) if isinstance(data, dict) else None
    return value if isinstance(value, int) else 1


def mark_current(project_json: Path | str) -> None:
    """Write the current format number, keeping every other key of the file."""
    from aec_rag.graph_scope import _read_project, _write_project

    path = Path(project_json)
    if not path.is_file():
        return
    data = _read_project(path)
    if data.get(_KEY) == INDEX_FORMAT:
        return
    data[_KEY] = INDEX_FORMAT
    _write_project(path, data, _KEY)


def _old_vector_files(vault: Path) -> list[Path]:
    """The 0.1 vector file of this vault: its own workspace first, then any other
    (a vault that was moved has another workspace name, same files)."""
    from aec_rag.rag_index import index_dir, workspace_of

    directory = index_dir(vault)
    own = directory / workspace_of(vault) / "vdb_chunks.json"
    others = sorted(p for p in directory.glob("*/vdb_chunks.json") if p != own)
    return ([own] if own.is_file() else []) + others


def _carry_file(conn: sqlite3.Connection, path: Path, wanted: dict[str, int], dim: int) -> int:
    """Copy from one 0.1 vector file the vectors of the chunks in ``wanted``
    (chunk id → rowid; carried ones are removed from it). Returns how many."""
    from aec_rag.lightrag_bridge import split_chunk_key

    stored = json.loads(path.read_text(encoding="utf-8"))
    if int(stored.get("embedding_dim") or 0) != dim or not stored.get("matrix"):
        return 0
    records = stored.get("data") or []
    matrix = np.frombuffer(base64.b64decode(stored.pop("matrix")), dtype=np.float32)
    if matrix.size != len(records) * dim:
        return 0
    matrix = matrix.reshape(len(records), dim)
    pairs = []
    for position, record in enumerate(records):
        split = split_chunk_key(str(record.get("__id__", "")))
        if split is not None and split[1] in wanted:
            pairs.append((wanted.pop(split[1]), position))
    del stored, records
    for start in range(0, len(pairs), _CARRY_BATCH):
        batch = pairs[start : start + _CARRY_BATCH]
        store_vectors(conn, [rowid for rowid, _ in batch], matrix[[p for _, p in batch]])
    return len(pairs)


def carry_over(conn: sqlite3.Connection, vault: Path, dim: int) -> int:
    """Copy the 0.1 vectors of the chunks that still lack one. Returns how many.

    Asked only for the chunks still missing, so an interrupted move resumes
    where it stopped. A file that cannot be read (half-written by a 0.1 run that
    was killed) is skipped: its chunks are embedded by the next ingest instead.
    """
    rows = {rowid for rowid, _ in missing(conn)}
    if not rows:
        return 0
    wanted = {
        chunk_id: rowid
        for rowid, chunk_id in conn.execute("SELECT id, chunk_id FROM chunks")
        if rowid in rows
    }
    carried = 0
    for path in _old_vector_files(vault):
        if not wanted:
            break
        try:
            carried += _carry_file(conn, path, wanted, dim)
        except (OSError, ValueError, KeyError, TypeError) as exc:
            # json.JSONDecodeError and binascii.Error are ValueErrors.
            _log.warning("aec-rag: 0.1 vector file %s not carried over: %s", path, exc)
    return carried


def upgrade(conn: sqlite3.Connection, vault: Path | str, dim: int) -> dict[str, Any]:
    """Bring the vault's index to the current format; a no-op once it is.

    Synchronous and model-free on purpose: the server runs it in a worker
    thread on its first search, the CLI before an ingest or a graph run.
    ``dim`` is the width of the project's embedding model
    (``open_embedder(...).embedding_dim``).

    Two moves, in this order, because the second removes what the first reads:
    level-1 vectors out of ``vdb_chunks.json`` into ``index.db`` (T93), then the
    knowledge graph out of LightRAG's files into ``lightrag.db`` (T94). The
    files go only after both; a graph that cannot be carried keeps its files
    and the format number, and level 1 works meanwhile.
    """
    from aec_rag.lightrag_storage import retire_files
    from aec_rag.rag_index import carry_graph_files, index_dir, workspace_of

    vault = Path(vault)
    project_json = vault / ".aecpilot" / "project.json"
    if read_format(project_json) >= INDEX_FORMAT:
        return {"upgraded": False}

    carried = carry_over(conn, vault, int(dim))
    left = len(missing(conn))
    if left:
        return {"upgraded": False, "carried": carried, "missing": left}
    try:
        graph = carry_graph_files(vault, int(dim))
    except Exception as exc:  # noqa: BLE001 — level 1 must keep working
        _log.warning("aec-rag: the graph was not carried over: %s", exc)
        return {"upgraded": False, "carried": carried, "graph_error": str(exc)}
    retired = retire_files(index_dir(vault), workspace_of(vault))
    mark_current(project_json)
    return {"upgraded": True, "carried": carried, "graph": graph, "files_retired": retired}
