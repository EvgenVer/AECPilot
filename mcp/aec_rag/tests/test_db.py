"""Tests for the index.db schema (task 1.13)."""

from __future__ import annotations

from aec_rag.db import open_index


def test_open_index_is_idempotent(tmp_path):
    path = tmp_path / "index.db"
    open_index(path)
    conn = open_index(path)  # second open against the same file must not raise

    assert conn.execute("SELECT count(*) FROM files").fetchone()[0] == 0


def test_files_fts_virtual_table_is_queryable(tmp_path):
    """FTS5 guard: fails loudly now if this SQLite build lacks FTS5, rather
    than surfacing only in task 2.9 when files_fts starts being populated.
    """
    conn = open_index(tmp_path / "index.db")

    conn.execute("INSERT INTO files_fts (rowid, content) VALUES (1, 'hello world')")
    row = conn.execute("SELECT rowid FROM files_fts WHERE files_fts MATCH 'hello'").fetchone()

    assert row == (1,)


def test_a_search_reads_while_a_scan_holds_its_write_transaction(tmp_path):
    """Full review 2026-12-02 (L29): a scan keeps one write transaction for its whole
    pass; in the rollback journal a reader waited out its busy timeout and got
    «database is locked». In WAL the reader sees the last committed state at once."""
    path = tmp_path / "index.db"
    writer = open_index(path)
    reader = open_index(path)
    reader.execute("PRAGMA busy_timeout = 0")

    # A long pass whose changes spill to the file holds this lock.
    writer.execute("BEGIN EXCLUSIVE")
    writer.execute(
        "INSERT INTO files (source_id, rel_path, status, indexed_at)"
        " VALUES ('s', 'a.pdf', 'ok', '2026-12-03')"
    )

    assert reader.execute("SELECT count(*) FROM files").fetchone()[0] == 0
    writer.commit()
    assert reader.execute("SELECT count(*) FROM files").fetchone()[0] == 1
