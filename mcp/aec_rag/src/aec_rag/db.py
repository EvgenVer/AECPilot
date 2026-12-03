"""Schema for ``index.db`` (lives at ``<vault>/.aecpilot/index.db``).

See docs/history/specs/workspace-sources.md (Data schemas) for the contract: a ``files``
table tracking every scanned file per source, plus a ``files_fts`` virtual
table — a stub in this task, populated with extracted text in task 2.9.
"""

from __future__ import annotations

import os
import sqlite3
from pathlib import Path

_SCHEMA = """
CREATE TABLE IF NOT EXISTS files (
    source_id TEXT NOT NULL,
    rel_path TEXT NOT NULL,
    size INTEGER,
    mtime REAL,
    sha256 TEXT,
    status TEXT NOT NULL CHECK (status IN ('ok', 'changed', 'deleted', 'detached')),
    skip_reason TEXT,
    indexed_at TEXT NOT NULL,
    UNIQUE (source_id, rel_path)
);

CREATE VIRTUAL TABLE IF NOT EXISTS files_fts USING fts5(content);

-- One row per chunk produced by aec_rag.chunk (task 2.9). `id` is deliberately
-- the rowid: `files_fts` is keyed by it, so the full-text row and the chunk it
-- belongs to are joined without a second key and without changing the FTS
-- table's declared shape.
CREATE TABLE IF NOT EXISTS chunks (
    id INTEGER PRIMARY KEY,
    chunk_id TEXT NOT NULL UNIQUE,
    source_id TEXT NOT NULL,
    rel_path TEXT NOT NULL,
    ordinal INTEGER NOT NULL,
    locator TEXT NOT NULL,
    is_table INTEGER NOT NULL,
    text TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS chunks_by_file ON chunks (source_id, rel_path);

-- What ingest has actually consumed, kept apart from `files` on purpose: that
-- table is the scanner's view of the disk, this one is the index's view of
-- itself, and the difference between the two sha256 values is exactly the
-- answer to "what still needs re-ingesting".
CREATE TABLE IF NOT EXISTS ingested_files (
    source_id TEXT NOT NULL,
    rel_path TEXT NOT NULL,
    sha256 TEXT NOT NULL,
    chunk_count INTEGER NOT NULL,
    ingested_at TEXT NOT NULL,
    UNIQUE (source_id, rel_path)
);

-- Which documents are in the knowledge graph, at which content (task 2.10b).
-- Index state, not project configuration: the *choice* of folders and files
-- lives in project.json and survives re-indexing, this table dies with the
-- index. The difference between the two is what «new files appeared in a
-- marked folder» means — see aec_rag.graph_scope.
CREATE TABLE IF NOT EXISTS graph_documents (
    source_id TEXT NOT NULL,
    rel_path TEXT NOT NULL,
    sha256 TEXT NOT NULL,
    chunk_count INTEGER NOT NULL,
    added_at TEXT NOT NULL,
    UNIQUE (source_id, rel_path)
);

-- PDF pages without a usable text layer and their recognition (task 3H.13).
-- Only such pages have a row: a page read from its layer is done in the first
-- pass. `sha256` is the content the row belongs to — a changed file starts over.
-- `text` keeps what recognition read, so a full re-index or a rebuild for
-- another embedding model never recognises the same page twice.
CREATE TABLE IF NOT EXISTS pdf_pages (
    source_id TEXT NOT NULL,
    rel_path TEXT NOT NULL,
    sha256 TEXT NOT NULL,
    page INTEGER NOT NULL,
    state TEXT NOT NULL CHECK (state IN ('pending', 'done', 'failed')),
    text TEXT,
    error TEXT,
    UNIQUE (source_id, rel_path, page)
);

-- The last failure of a file, per stage (task 3J.7): what the Index page shows
-- after the run that produced it is long gone. A success at the same stage
-- removes the row. `code` is from the closed list in aec_rag.errors; `detail`
-- is the library's own words. Recognition failures stay per page in pdf_pages.
-- Values of the index itself (task T93): `vector_dim`, the width of the level-1
-- vectors, written when the first one is stored (aec_rag.vectors). The vector
-- table `chunk_vectors` and its trigger are created at that moment too: their
-- declaration needs the width.
CREATE TABLE IF NOT EXISTS index_meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);

CREATE TABLE IF NOT EXISTS file_errors (
    source_id TEXT NOT NULL,
    rel_path TEXT NOT NULL,
    sha256 TEXT NOT NULL,
    stage TEXT NOT NULL CHECK (stage IN ('index', 'graph')),
    code TEXT NOT NULL,
    detail TEXT NOT NULL,
    at TEXT NOT NULL,
    UNIQUE (source_id, rel_path, stage)
);
"""


_DRIVE_REMOTE = 4  # GetDriveTypeW: a mapped network drive


def on_network_drive(path: Path | str) -> bool:
    """True for a UNC path (`\\\\server\\share\\…`) or a drive Windows reports as remote."""
    text = str(path)
    if text.startswith(("\\\\", "//")):
        return True
    if os.name != "nt":
        return False
    drive = os.path.splitdrive(os.path.abspath(text))[0]
    if not drive:
        return False
    import ctypes

    return ctypes.windll.kernel32.GetDriveTypeW(f"{drive}\\") == _DRIVE_REMOTE


def open_index(path: Path | str) -> sqlite3.Connection:
    """Open (creating if needed) the index.db at ``path``, ensuring its schema.

    Idempotent: safe to call repeatedly against the same path, including
    across separate connections (``CREATE TABLE/VIRTUAL TABLE IF NOT
    EXISTS``).
    """
    # `check_same_thread=False` because mcp 2.0 runs a SYNC tool body on a worker
    # thread while an ASYNC one stays on the event loop (measured, task 3.B0б:
    # sync -> a pool thread, async -> the loop thread). The same connection is
    # therefore touched from more than one thread, and sqlite3's default would
    # refuse the second one. Safe here because of what the two kinds do: every
    # writer of this database lives in an async body (`ingest`/`add_documents_to_graph`,
    # run by the app's ingest runner and, in tests, the runner tools), so
    # writes stay serialized by the single-threaded loop; the sync bodies only
    # read. On mcp 1.x every body ran on the loop and this never came up.
    conn = sqlite3.connect(str(path), check_same_thread=False)
    # Task T93: the level-1 vectors are a sqlite-vec table, and a trigger on
    # `chunks` deletes a chunk's vector with it — so every connection that can
    # delete a chunk needs the extension, not only the ones that search.
    from aec_rag.vectors import load_extension

    load_extension(conn)
    # Full review L29: a scan holds one write transaction for its whole pass; in the
    # rollback journal `rag_query` waited out its busy timeout and failed with
    # «database is locked». WAL lets readers see the last commit meanwhile (the
    # graph store next to it is in WAL already). The mode is kept in the file.
    # Review of that fix: WAL needs memory shared between the processes, which a network
    # file system does not give (sqlite.org/wal.html) — a project on a shared drive keeps
    # the rollback journal and the old wait.
    conn.execute(f"PRAGMA journal_mode={'DELETE' if on_network_drive(path) else 'WAL'}")
    conn.executescript(_SCHEMA)
    conn.commit()
    return conn
