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
(``ingest`` fills every gap at its start, with progress). Then the level-1 copies
are taken out of LightRAG when nothing else lives there — a project with no
knowledge graph; a graph's documents stay where they are until LightRAG's own
storage moves (T94).

The number is written only when every chunk of an ingested file has its vector:
until then the move is simply tried again by the next search or run.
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

INDEX_FORMAT = 2
_KEY = "index_format"
_CARRY_BATCH = 1000
# The files LightRAG 1.5.7 keeps in its workspace folder with the default
# storages (JSON KV, NanoVectorDB, NetworkX).
_LIGHTRAG_FILES = ("kv_store_*.json", "vdb_*.json", "graph_chunk_entity_relation.graphml")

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
    _write_project(path, data)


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


def _retire_lightrag_level1(conn: sqlite3.Connection, vault: Path) -> bool:
    """Remove LightRAG's storage files when it holds no graph document — then
    everything in them is level 1, which now lives in ``index.db``. Only files
    of LightRAG's own names go; anything else in the folder is not ours."""
    from aec_rag.rag_index import index_dir

    if conn.execute("SELECT 1 FROM graph_documents LIMIT 1").fetchone() is not None:
        return False
    for pattern in _LIGHTRAG_FILES:
        for path in index_dir(vault).glob(f"*/{pattern}"):
            if path.is_file():
                path.unlink()
    return True


def upgrade(conn: sqlite3.Connection, vault: Path | str, dim: int) -> dict[str, Any]:
    """Bring the vault's index to the current format; a no-op once it is.

    Synchronous and model-free on purpose: the server runs it in a worker
    thread on its first search, the CLI before an ingest. ``dim`` is the width
    of the project's embedding model (``open_embedder(...).embedding_dim``).
    """
    vault = Path(vault)
    project_json = vault / ".aecpilot" / "project.json"
    if read_format(project_json) >= INDEX_FORMAT:
        return {"upgraded": False}

    carried = carry_over(conn, vault, int(dim))
    left = len(missing(conn))
    if left:
        return {"upgraded": False, "carried": carried, "missing": left}
    retired = _retire_lightrag_level1(conn, vault)
    mark_current(project_json)
    return {"upgraded": True, "carried": carried, "lightrag_retired": retired}
