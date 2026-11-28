"""Command-line entry point for aec-rag (task 1.14): `aec-rag scan --project
<vault or project.json path>` scans every configured source into
``<vault>/.aecpilot/index.db`` and prints a JSON change report to stdout.

Also `aec-rag detach --project <...> --source <id>` (task 1.16): marks that
source's `files` rows `detached` in `index.db` without touching anything
else — spawned by the desktop app right after it removes the source from
project.json (apps/desktop/src/main/project-manager.ts's
`removeSourceFromProject`), best-effort (see docs/history/specs/workspace-sources.md's
"Отключение источника"). `scan` self-heals a `detach` that lost a lock race
against it: see `run_scan`'s docstring for the orphan-sweep it runs after
every scan cycle.

Spawned by the desktop app's scan scheduler (apps/desktop/src/main/
scan-runner.ts) once per scheduled tick / "scan now" click; also runnable by
hand for verification (see docs/history/specs/workspace-sources.md's "Детект изменений").
"""

from __future__ import annotations

import argparse
import json
import sqlite3
import sys
from pathlib import Path

from aec_rag.db import open_index
from aec_rag.index_exclude import excluded_paths
from aec_rag.indexer import detach_source, scan_source
from aec_rag.project_config import ProjectConfigError, parse_project_config
from aec_rag.project_scope import (
    PROJECT_SOURCE_ID,
    ProjectPathError,
    all_roots,
    read_project_index,
    vault_of,
)
from aec_rag.rag_index import RagIndexError


def _resolve_project_json(project_arg: Path) -> Path:
    """Accepts either a vault directory or a direct path to its
    `.aecpilot/project.json` — the desktop app passes the vault path, but a
    direct project.json path is handy for manual/ad-hoc runs.
    """
    if project_arg.is_dir():
        candidate = project_arg / ".aecpilot" / "project.json"
        if not candidate.is_file():
            raise ProjectConfigError(f"project.json not found under vault: {project_arg}")
        return candidate
    return project_arg


#: Substrings SQLite uses when the lock, not the query, is the problem.
LOCK_MARKERS = ("database is locked", "database is busy")


def explain_operational_error(exc: sqlite3.OperationalError, command: str = "") -> str:
    """Turn SQLite's `database is locked` into something a person can act on.

    Task 4D-9, owner decision 2026-08-17. The refusal itself is legitimate and
    stays: `index.db` takes one writer at a time, and a scan holds its
    transaction for the whole pass — it hashes every file inside it — so the
    five seconds a second writer waits are nowhere near enough to outlast a
    running one. What was wrong is that the message explained none of that.

    `detach` keeps its own ending, and it is not decoration: a source left
    un-detached IS picked up by `run_scan`'s orphan sweep on the next cycle, so
    there the honest advice is "you may also do nothing". For every other
    command the work simply did not happen and has to be repeated.
    """
    text = str(exc).lower()
    if not any(marker in text for marker in LOCK_MARKERS):
        return f"aec-rag: {exc}"
    common = (
        "aec-rag: индекс проекта занят другим процессом — скорее всего открытым "
        "приложением, которое сканирует источники. index.db принимает одного писателя "
        "за раз, а скан держит запись до конца прохода. "
    )
    if command == "detach":
        return common + (
            "Пометка будет доделана следующим сканом — или закройте приложение и повторите команду."
        )
    return common + "Закройте приложение (или дождитесь конца его скана) и повторите команду."


def run_scan(project_arg: Path) -> dict:
    """Scans every source declared in `project_arg`'s project.json into that
    vault's `.aecpilot/index.db`. Returns `{"sources": {source_id: report}}`
    — one `scan_source` report (see aec_rag.indexer) per configured source —
    plus `"detached_orphans": {source_id: n}` (only present when non-empty)
    from the self-healing sweep below.

    Fix-iteration (task 1.16, review major): a source can be removed from
    project.json (apps/desktop's `removeSourceFromProject`) while a scan or a
    racing `aec-rag detach` is still holding index.db's write lock against
    that same source — a `detach` that loses that race (SQLite's
    `busy_timeout` expires) fails, and the desktop side's best-effort catch
    swallows that failure, which would otherwise leave the source's rows
    stuck `"ok"`/`"changed"` forever (it's no longer in project.json, so no
    future scan ever visits it again to fix that). To make this
    self-healing, every scan finishes with a sweep: any `source_id` found in
    index.db (with at least one non-`"detached"` row) that is *not* among
    the source ids just read from project.json gets `detach_source`'d right
    here — converging the index within one scan cycle no matter what a prior
    scan/detach race left behind. Idempotent: a source with nothing left to
    detach contributes no entry to `detached_orphans`, and once every
    orphaned row is `"detached"` the next scan's sweep finds nothing to do.
    """
    project_path = _resolve_project_json(project_arg)
    roots = parse_project_config(project_path)

    index_db_path = project_path.parent / "index.db"
    conn = open_index(index_db_path)
    try:
        # Task 3L.3: files a person took out of the index are not read.
        reports = {
            root.id: scan_source(
                conn, root.id, root.root_path, exclude=excluded_paths(project_path, root.id)
            )
            for root in roots
        }
        # Task 3K.2: the project's own files — only those a person marked.
        reports[PROJECT_SOURCE_ID] = scan_source(
            conn,
            PROJECT_SOURCE_ID,
            vault_of(project_path),
            only=[entry.path for entry in read_project_index(project_path)],
        )

        configured_ids = {root.id for root in roots} | {PROJECT_SOURCE_ID}
        rows = conn.execute(
            "SELECT DISTINCT source_id FROM files WHERE status != 'detached'"
        ).fetchall()
        orphan_ids = {source_id for (source_id,) in rows if source_id not in configured_ids}
        detached_orphans = {
            source_id: count
            for source_id in orphan_ids
            if (count := detach_source(conn, source_id)) > 0
        }
    finally:
        conn.close()

    result: dict = {"sources": reports}
    if detached_orphans:
        result["detached_orphans"] = detached_orphans
    return result


def run_detach(project_arg: Path, source_id: str) -> dict:
    """Marks every `index.db` row for `source_id` as `detached` (task 1.16),
    without ever creating an index.db that didn't already exist: a source
    can be disconnected before it was ever scanned, and that's not an error
    -- this returns `{"source_id": source_id, "detached": 0}` rather than
    failing. `project_arg` must still resolve to a valid project.json (the
    vault itself being unreadable/missing IS fatal, same as `run_scan`) --
    only a *missing index.db next to it* is tolerated.
    """
    project_path = _resolve_project_json(project_arg)
    if not project_path.is_file():
        raise ProjectConfigError(f"project.json not found: {project_path}")
    index_db_path = project_path.parent / "index.db"
    if not index_db_path.is_file():
        return {"source_id": source_id, "detached": 0}

    conn = open_index(index_db_path)
    try:
        detached = detach_source(conn, source_id)
    finally:
        conn.close()

    return {"source_id": source_id, "detached": detached}


def _print_fatal(exc: BaseException) -> None:
    """One stdout line ``{"fatal": {code, detail}}`` — the reason a run could
    not start, in the shape the app reads progress in (task 3J.7)."""
    from aec_rag.errors import classify

    code, detail = classify(exc)
    print(json.dumps({"fatal": {"code": code, "detail": detail}}, ensure_ascii=False), flush=True)


def run_ingest(project_arg: Path, *, mode: str, paths: list[str] | None = None) -> dict:
    """Tier-1 ingest over every scanned file (task 2.10), reporting as it goes.

    Progress is written to stdout as one JSON object per line while the run is
    in flight, and the final report is the last line. That shape is what lets
    the desktop app show a live indicator without a second channel — it is the
    same thing `scan` already does, and the app already knows how to read it.

    ``paths`` narrows the run to those files and folders (task 3H.18) — each a
    ``<source>/<rel path>`` string, the shape `graph-add` takes. Both passes
    honour it.
    """
    import asyncio

    from aec_rag.index_format import upgrade
    from aec_rag.ingest import ingest
    from aec_rag.rag_index import load_settings, open_embedder
    from aec_rag.rag_index import open_index as open_rag_index

    project_path = _resolve_project_json(project_arg)
    roots = all_roots(project_path)
    vault = project_path.parent.parent
    settings = load_settings(project_path)

    def emit(progress) -> None:
        print(json.dumps({"progress": progress.as_dict()}, ensure_ascii=False), flush=True)

    should_stop = _listen_for_stop()

    async def run() -> dict:
        conn = open_index(project_path.parent / "index.db")
        graph: list = []

        async def open_graph():
            # LightRAG holds only the knowledge graph since T93: opened only when
            # a changed graph document has to leave it.
            if not graph:
                graph.append(await open_rag_index(vault, settings))
            return graph[0]

        try:
            embed = await open_embedder(vault, settings)
            # T93: a 0.1 index carries its vectors over first (no model call);
            # `ingest` computes what could not be carried, and the format is
            # marked once nothing is missing.
            upgrade(conn, vault, embed.embedding_dim)
            source_ids, rel_paths = (None, None) if not paths else _narrow(roots, paths)
            report = await ingest(
                conn,
                embed,
                roots,
                mode=mode,
                source_ids=source_ids,
                rel_paths=rel_paths,
                on_progress=emit,
                should_stop=should_stop,
                graph=open_graph,
            )
            upgrade(conn, vault, embed.embedding_dim)
            return report.as_dict()
        finally:
            conn.close()

    return asyncio.run(run())


def _listen_for_stop():
    """A line «stop» on stdin asks the run to stop at the next file or page
    (task 3H.16) — how the desktop's «Остановить» reaches it without killing a
    process that may be in the middle of writing the vector store. The end of
    stdin is not a request: a run started with no stdin at all must not stop
    at once.

    Returns the ``should_stop`` check, which only reads what is already in the
    pipe. D-194: a thread left waiting on a Windows pipe hung the run — the
    next native module to load (numpy, from LightRAG) blocked behind that read
    for good, and the owner's indexing sat at zero (2026-10-08)."""
    import os

    try:
        fd = sys.stdin.fileno()
    except (AttributeError, OSError, ValueError):
        return lambda: False

    received = b""
    stopped = False

    def available() -> int:
        if sys.platform == "win32":
            import ctypes
            import msvcrt
            from ctypes import wintypes

            count = wintypes.DWORD()
            peek = ctypes.windll.kernel32.PeekNamedPipe
            if not peek(msvcrt.get_osfhandle(fd), None, 0, None, ctypes.byref(count), None):
                return 0  # not a pipe, or the desktop closed it
            return count.value
        import select

        return 4096 if select.select([fd], [], [], 0)[0] else 0

    def should_stop() -> bool:
        nonlocal received, stopped
        if stopped:
            return True
        try:
            size = available()
            chunk = os.read(fd, size) if size else b""
        except OSError:
            return False
        received += chunk
        stopped = any(line.strip() == b"stop" for line in received.split(b"\n"))
        return stopped

    return should_stop


def _narrow(roots: dict[str, str], paths: list[str]) -> tuple[list[str], list[str]]:
    """``<source>/<rel path>`` strings → the sources and the paths inside them.

    The same shape the graph commands take (`graph_scope.file_path`), so the
    tree's «Проиндексировать» and «Добавить в граф» name a place alike. A path
    in no connected source is refused by name: «index this» on something the
    index does not cover would otherwise finish silently with nothing done.
    """
    from aec_rag.graph_scope import clean_path

    source_ids: list[str] = []
    rel_paths: list[str] = []
    for raw in paths:
        source_id, _, rel = clean_path(raw).partition("/")
        if source_id not in roots:
            raise ValueError(f"путь вне подключённых источников: {raw}")
        source_ids.append(source_id)
        rel_paths.append(rel)
    return sorted(set(source_ids)), rel_paths


def run_graph_preview(
    project_arg: Path, paths: list[str], kind: str, *, rebuild: bool = False
) -> dict:
    """What adding ``paths`` to the graph would cost, writing nothing (task 5.15).

    The app asks this from the explorer's context menu, before showing the
    confirmation UR24 requires. The one thing this command must never do is mark
    anything: a person who answers «нет» has to find the project exactly as it
    was, index included.

    ``rebuild`` prices «Перестроить граф» instead (task 3L.7): no new marks,
    everything the marks cover extracted again.
    """
    from aec_rag.graph_scope import preview_add, preview_rebuild

    project_path = _resolve_project_json(project_arg)
    index_db_path = project_path.parent / "index.db"
    if not index_db_path.is_file():
        # Opening the index here would CREATE it, and a preview that leaves a
        # file behind is not a preview. Nothing is indexed, so there is nothing
        # to forecast — and the app has to say that, not show a confident zero.
        return {
            "documents": 0,
            "chunks_estimate": 0,
            "not_indexed": 0,
            "adds": [],
            "entries": [],
            "index_missing": True,
        }

    conn = open_index(index_db_path)
    try:
        if rebuild:
            preview = preview_rebuild(conn, project_path)
        else:
            preview = preview_add(conn, project_path, paths, dict.fromkeys(paths, kind))
    finally:
        conn.close()
    return {**preview, "index_missing": False}


def run_graph_add(project_arg: Path, paths: list[str], kind: str, *, rebuild: bool = False) -> dict:
    """Mark ``paths`` and build the graph over what is pending (task 5.15, UR24).

    Tier 2: one model call per chunk. Spawned only after the person agreed to the
    forecast `graph-preview` printed, which is why this command does not ask
    anything of its own.

    Progress streams as one JSON object per line, exactly as `ingest` does — a
    run over a real folder takes minutes, and an indicator that only moves at the
    end is the same as no indicator.

    The choice is written down FIRST, the way the `rag_graph_add` tool writes it:
    the scope is what the interface shows as «что входит в граф», and documents in
    the graph that nobody marked would make that answer a lie.

    ``rebuild`` is «Перестроить граф» (task 3L.7): nothing new is marked, and
    every document the marks cover is extracted again — the ones already in the
    graph too, with the entity types the prompt carries now.
    """
    import asyncio

    from aec_rag.graph_scope import (
        add_documents_to_graph,
        add_to_scope,
        estimate,
        pending_for_scope,
        read_scope,
        scope_files,
    )
    from aec_rag.index_format import upgrade
    from aec_rag.ingest import Progress
    from aec_rag.rag_index import load_settings, open_embedder
    from aec_rag.rag_index import open_index as open_rag_index

    project_path = _resolve_project_json(project_arg)
    vault = project_path.parent.parent
    settings = load_settings(project_path)

    def emit(progress: Progress) -> None:
        print(json.dumps({"progress": progress.as_dict()}, ensure_ascii=False), flush=True)

    async def run() -> dict:
        conn = open_index(project_path.parent / "index.db")
        try:
            if rebuild:
                pending = scope_files(conn, read_scope(project_path))
            else:
                entries = add_to_scope(project_path, paths, dict.fromkeys(paths, kind))
                pending = pending_for_scope(conn, entries)
            forecast = estimate(conn, pending)
            # Said before the model is even opened: the total is what the person
            # agreed to, and the app shows «0 из N» while extraction starts.
            emit(Progress(stage="started", done=0, total=forecast["documents"]))

            # Review of T93: adding to the graph is a run like any other and
            # brings an old index to the current format first (no model call).
            embed = await open_embedder(vault, settings)
            upgrade(conn, vault, embed.embedding_dim)
            rag = await open_rag_index(vault, settings)

            def note(done: int, total: int, file, chunks: int) -> None:
                emit(
                    Progress(
                        stage="graph",
                        done=done,
                        total=total,
                        source_id=file.source_id,
                        rel_path=file.rel_path,
                        chunks=chunks,
                    )
                )

            def chunk(done: int, total: int, file, index: int, chunks: int, entities: int) -> None:
                # Inside one document (task 3M.4): «документ N из M · фрагмент i
                # из K · извлечено сущностей S». ``done`` counts finished ones.
                progress = Progress(
                    stage="extracting",
                    done=done - 1,
                    total=total,
                    source_id=file.source_id,
                    rel_path=file.rel_path,
                    chunks=chunks,
                ).as_dict()
                line = {"progress": {**progress, "chunk": index, "entities": entities}}
                print(json.dumps(line, ensure_ascii=False), flush=True)

            report = await add_documents_to_graph(
                conn, rag, pending, on_progress=note, on_chunk=chunk, force=rebuild
            )
            return {**report, "forecast": forecast}
        finally:
            conn.close()

    return asyncio.run(run())


def run_project_include(project_arg: Path, paths: list[str]) -> dict:
    """Mark project files for the index and scan them (task 3K.3, SPEC UR45).

    ``selected`` is every file the paths name now, marked before or not: the app
    indexes exactly those next — a second «Включить в индекс» on a file whose
    first run was stopped must still index it.
    """
    from aec_rag.project_scope import add_to_project_index, clean_rel, expand

    project_path = _resolve_project_json(project_arg)
    vault = vault_of(project_path)
    selected = sorted({rel for path in paths for rel in expand(vault, clean_rel(path))})
    added = add_to_project_index(project_path, paths)
    marked = [entry.path for entry in read_project_index(project_path)]
    conn = open_index(project_path.parent / "index.db")
    try:
        scan = scan_source(conn, PROJECT_SOURCE_ID, vault, only=marked)
    finally:
        conn.close()
    return {"selected": selected, "added": added, "files": marked, "scan": scan}


def run_project_exclude(project_arg: Path, paths: list[str]) -> dict:
    """Take project files out of the index and the graph, then unmark them
    (task 3K.3). The mark goes LAST: a run that fails halfway leaves the files
    marked, and the person's second click finishes the job."""
    import asyncio

    from aec_rag.lightrag_bridge import delete_document
    from aec_rag.project_scope import (
        forget_files,
        graph_document_ids,
        marked_under,
        remove_from_project_index,
    )
    from aec_rag.rag_index import index_dir, load_settings
    from aec_rag.rag_index import open_index as open_rag_index

    project_path = _resolve_project_json(project_arg)
    vault = vault_of(project_path)
    targets = marked_under(project_path, paths)
    index_db_path = project_path.parent / "index.db"
    if targets and index_db_path.is_file():
        conn = open_index(index_db_path)
        try:
            doc_ids = graph_document_ids(conn, targets)
            if doc_ids and index_dir(vault).is_dir():

                async def drop() -> None:
                    rag = await open_rag_index(vault, load_settings(project_path))
                    for doc_id in doc_ids:
                        await delete_document(rag, doc_id)

                asyncio.run(drop())
            forget_files(conn, targets)
        finally:
            conn.close()
    removed = remove_from_project_index(project_path, paths)
    return {"removed": removed, "files": [entry.path for entry in read_project_index(project_path)]}


def run_index_exclude(project_arg: Path, places: list[str]) -> dict:
    """Take source files out of the index (task 3L.3, SPEC UR46): what the
    index holds of them goes — fragments, vectors, the graph document, the
    inventory rows — and the place is written down so the scan skips it.

    The list is written FIRST, unlike ``project-exclude``: a run that fails
    halfway then leaves a file the next scan does not bring back, and the
    second click finishes removing what is left.
    """
    import asyncio

    from aec_rag.index_exclude import add_index_exclude, indexed_under, split_place
    from aec_rag.lightrag_bridge import delete_document
    from aec_rag.project_scope import forget_files, graph_document_ids
    from aec_rag.rag_index import index_dir, load_settings
    from aec_rag.rag_index import open_index as open_rag_index

    project_path = _resolve_project_json(project_arg)
    vault = vault_of(project_path)
    source_ids = [root.id for root in parse_project_config(project_path)]
    targets = [split_place(place, source_ids) for place in places]
    added = add_index_exclude(project_path, targets)
    removed: list[str] = []
    index_db_path = project_path.parent / "index.db"
    if index_db_path.is_file():
        conn = open_index(index_db_path)
        try:
            for source_id, path in targets:
                rels = indexed_under(conn, source_id, path)
                doc_ids = graph_document_ids(conn, rels, source_id)
                if doc_ids and index_dir(vault).is_dir():

                    async def drop(ids: list[str] = doc_ids) -> None:
                        rag = await open_rag_index(vault, load_settings(project_path))
                        for doc_id in ids:
                            await delete_document(rag, doc_id)

                    asyncio.run(drop())
                forget_files(conn, rels, source_id)
                removed.extend(f"{source_id}/{rel}" for rel in rels)
        finally:
            conn.close()
    return {"added": added, "removed": removed, "excluded": excluded_places(project_path)}


def run_index_include(project_arg: Path, places: list[str]) -> dict:
    """Put excluded source files back (task 3L.3): off the list, then a scan
    of their sources, so the app's next ingest of these places reads them."""
    from aec_rag.index_exclude import remove_index_exclude, split_place

    project_path = _resolve_project_json(project_arg)
    roots = parse_project_config(project_path)
    targets = [split_place(place, [root.id for root in roots]) for place in places]
    returned = remove_index_exclude(project_path, targets)
    touched = {source_id for source_id, _path in targets}
    conn = open_index(project_path.parent / "index.db")
    try:
        scan = {
            root.id: scan_source(
                conn, root.id, root.root_path, exclude=excluded_paths(project_path, root.id)
            )
            for root in roots
            if root.id in touched
        }
    finally:
        conn.close()
    return {"returned": returned, "excluded": excluded_places(project_path), "scan": scan}


def excluded_places(project_path: Path) -> list[str]:
    from aec_rag.index_exclude import read_index_exclude

    return [entry.place for entry in read_index_exclude(project_path)]


def run_status(project_arg: Path) -> dict:
    """What the index holds, for the desktop's indicator (task 2.15).

    The same numbers the `rag_status` MCP tool answers with, reached without a
    gateway: the app shows them on every project open and after every scan, and
    routing that through the agent's tool channel would make the indicator
    depend on a live session.
    """
    from aec_rag.graph_scope import estimate, graph_stats, pending_for_scope, read_scope
    from aec_rag.store import index_stats

    project_path = _resolve_project_json(project_arg)
    index_db_path = project_path.parent / "index.db"
    if not index_db_path.is_file():
        return {
            "files_total": 0,
            "files_indexed": 0,
            "chunks_total": 0,
            "stale_count": 0,
            "last_ingest_at": None,
            "graph": {
                "documents": 0,
                "chunks": 0,
                "documents_outside": 0,
                "covers_whole_project": False,
            },
            "graph_pending": {"documents": 0, "chunks_estimate": 0, "not_indexed": 0},
        }

    conn = open_index(index_db_path)
    try:
        stats = index_stats(conn)
        row = conn.execute("SELECT max(ingested_at) FROM ingested_files").fetchone()
        entries = read_scope(project_path)
        pending = pending_for_scope(conn, entries)
        return {
            **stats,
            "last_ingest_at": row[0] if row else None,
            "graph": graph_stats(conn),
            "graph_pending": estimate(conn, pending),
            "graph_entries": [entry.as_dict() for entry in entries],
        }
    finally:
        conn.close()


def run_inventory(project_arg: Path) -> dict:
    """Every file of the project with its index, scan and graph state (3J.8)."""
    from aec_rag.graph_scope import read_scope
    from aec_rag.inventory import empty_inventory, inventory

    project_path = _resolve_project_json(project_arg)
    source_ids = [root.id for root in parse_project_config(project_path)] + [PROJECT_SOURCE_ID]
    index_db_path = project_path.parent / "index.db"
    if not index_db_path.is_file():
        return empty_inventory()
    conn = open_index(index_db_path)
    try:
        return inventory(conn, read_scope(project_path), source_ids)
    finally:
        conn.close()


def run_duplicates(project_arg: Path) -> dict:
    """Одинаковые и почти одинаковые документы по текстам индекса (T97, UR66).

    Только читает: список показывается человеку, а решать, что с ним делать,
    ему же — программа ничего не удаляет и не исключает."""
    from aec_rag.duplicates import find_duplicates

    project_path = _resolve_project_json(project_arg)
    index_db_path = project_path.parent / "index.db"
    if not index_db_path.is_file():
        return {"files_checked": 0, "groups": []}
    conn = open_index(index_db_path)
    try:
        return find_duplicates(conn)
    finally:
        conn.close()


def run_graph_export(
    project_arg: Path,
    limit: int,
    document: tuple[str, str] | None,
    view: str = "entities",
) -> dict:
    """The knowledge graph with a layout, for the Index page (3J.13).

    ``view="documents"`` is the map of documents instead (task 3L.8).
    """
    from aec_rag.graph_export import export_documents, export_graph

    project_path = _resolve_project_json(project_arg)
    vault = project_path.parent.parent
    index_db_path = project_path.parent / "index.db"
    conn = open_index(index_db_path) if index_db_path.is_file() else None
    try:
        if view == "documents":
            return export_documents(conn, vault)
        return export_graph(conn, vault, limit=limit, document=document)
    finally:
        if conn is not None:
            conn.close()


def run_serve(project_arg: Path) -> None:
    """Run the aec-rag MCP server over stdio (task 2.10)."""
    from aec_rag.server import build_server

    build_server(_resolve_project_json(project_arg)).run()


def run_check_quotes(project_arg: Path, answer: str) -> dict:
    """Второй рубеж сверки выдержек (SPEC UR26, задача 3.31).

    На вход — текст ответа целиком, на выход — каждая выдержка с вердиктом.
    Приложение показывает ответ дословно и лишь помечает непрошедшие: переписать
    ответ агента оно не вправе, а «этой фразы в источнике нет» — именно то, что
    человеку нужно знать.

    Одним процессом на ответ, а не на выдержку: ответ с пятью цитатами не должен
    стоить пяти запусков python.

    Выдержка сверяется с текстом БЛИЖАЙШЕЙ ПРЕДШЕСТВУЮЩЕЙ ссылки — так её и
    ставит скил (ссылка, следом выдержка). Выдержка до первой ссылки сверяется
    со всем процитированным в ответе: она может относиться к чему угодно из
    названного ниже, и придираться к порядку здесь значило бы помечать верные
    цитаты.
    """
    from aec_rag.citation import parse_citations
    from aec_rag.evidence import EvidenceUnavailable, check_quote, chunk_text, find_quotes

    project_path = _resolve_project_json(project_arg)
    index_db_path = project_path.parent / "index.db"
    if not index_db_path.is_file():
        return {"available": False, "reason": "индекс не собран", "quotes": []}

    conn = open_index(index_db_path)
    try:
        citations = parse_citations(answer)
        # Task T96 (UR65): the text of every cited place, in the order of the
        # citations, so the app can check the answer's numbers against it.
        # Taken from index.db, never from what the model sent.
        texts = [chunk_text(conn, citation) for citation in citations]
        everything = "\n".join(texts)
        sources = [{"index": i, "text": text} for i, text in enumerate(texts)]
        results = []
        for quote in find_quotes(answer):
            citation = quote.citation(citations)
            evidence = chunk_text(conn, citation) if citation else everything
            try:
                verdict = check_quote(quote.text, evidence)
            except EvidenceUnavailable as exc:
                # Сверять нечем — и это НЕ «прошло». Молчаливое «ок» убрало бы
                # гарантию, оставив её вид.
                return {"available": False, "reason": str(exc), "quotes": []}
            results.append({"text": quote.text, "start": quote.start, "end": quote.end, **verdict})
        return {"available": True, "quotes": results, "sources": sources}
    finally:
        conn.close()


def run_wiki_init(project_arg: Path) -> dict:
    """Скелет вики (задача 4.7). Вызывается и скилом через MCP, и руками."""
    from aec_rag.wiki import init_wiki

    project_json = _resolve_project_json(project_arg)
    result = init_wiki(project_json.parent.parent)
    return {
        "created_dirs": result.created_dirs,
        "created_files": result.created_files,
        "wiki_path": result.wiki_path,
    }


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(prog="aec-rag")
    subparsers = parser.add_subparsers(dest="command", required=True)

    scan_parser = subparsers.add_parser("scan", help="Scan every configured source")
    scan_parser.add_argument(
        "--project",
        required=True,
        type=Path,
        help="Path to the vault directory or its .aecpilot/project.json",
    )

    detach_parser = subparsers.add_parser(
        "detach", help="Mark a disconnected source's index.db rows as detached"
    )
    detach_parser.add_argument(
        "--project",
        required=True,
        type=Path,
        help="Path to the vault directory or its .aecpilot/project.json",
    )
    detach_parser.add_argument(
        "--source",
        required=True,
        help="Id of the source being disconnected",
    )

    ingest_parser = subparsers.add_parser(
        "ingest", help="Parse, chunk and index every scanned document (tier 1)"
    )
    ingest_parser.add_argument("--project", required=True, type=Path)
    ingest_parser.add_argument(
        "--full",
        action="store_true",
        help="Re-read every file, not only the ones whose content changed",
    )
    ingest_parser.add_argument(
        "--rebuild",
        action="store_true",
        help="Drop the built index first (another embedding model), then re-read every file",
    )
    ingest_parser.add_argument(
        "--path",
        action="append",
        dest="paths",
        default=None,
        help="Only this <source>/<path> file or folder (repeatable)",
    )

    status_parser = subparsers.add_parser("status", help="Print what the index holds")
    status_parser.add_argument("--project", required=True, type=Path)

    inventory_parser = subparsers.add_parser(
        "inventory", help="Print every file with its index, scan and graph state"
    )
    inventory_parser.add_argument("--project", required=True, type=Path)

    duplicates_parser = subparsers.add_parser(
        "duplicates", help="Print identical and near-identical documents of the index"
    )
    duplicates_parser.add_argument("--project", required=True, type=Path)

    from aec_rag.graph_export import DEFAULT_LIMIT, parse_document

    export_parser = subparsers.add_parser(
        "graph-export", help="Print the knowledge graph with a layout (only reads)"
    )
    export_parser.add_argument("--project", required=True, type=Path)
    export_parser.add_argument("--limit", type=int, default=DEFAULT_LIMIT)
    export_parser.add_argument(
        "--document",
        type=parse_document,
        default=None,
        help="Only entities of this '<source_id>/<relative path>' document",
    )
    export_parser.add_argument(
        "--view",
        choices=("entities", "documents"),
        default="entities",
        help="'documents' — the map of documents and what links them (3L.8)",
    )

    # Both graph commands take the same three arguments, and `--kind` applies to
    # every `--path` given: the interface marks one node from a context menu, and
    # a per-path kind would be a flag nobody calls.
    for name, help_text in (
        ("graph-preview", "How much adding paths to the graph would cost (writes nothing)"),
        ("graph-add", "Add paths to the project's knowledge graph (tier 2 — costs money)"),
    ):
        graph_parser = subparsers.add_parser(name, help=help_text)
        graph_parser.add_argument("--project", required=True, type=Path)
        graph_parser.add_argument(
            "--path",
            action="append",
            dest="paths",
            default=[],
            help="'<source_id>/<relative path>', or a bare source id for its root; repeatable",
        )
        graph_parser.add_argument("--kind", choices=("folder", "file"), default="folder")
        graph_parser.add_argument(
            "--rebuild",
            action="store_true",
            help="No new marks: extract everything already marked again (3L.7)",
        )

    for name, help_text in (
        ("project-include", "Mark project files for the index and scan them (UR45)"),
        ("project-exclude", "Take project files out of the index and the graph, unmark them"),
    ):
        project_files_parser = subparsers.add_parser(name, help=help_text)
        project_files_parser.add_argument("--project", required=True, type=Path)
        project_files_parser.add_argument(
            "--path",
            required=True,
            action="append",
            dest="paths",
            help="A file or folder relative to the project folder; repeatable",
        )

    for name, help_text in (
        ("index-exclude", "Take source files out of the index; the scan skips them (UR46)"),
        ("index-include", "Put excluded source files back and scan their sources"),
    ):
        exclude_parser = subparsers.add_parser(name, help=help_text)
        exclude_parser.add_argument("--project", required=True, type=Path)
        exclude_parser.add_argument(
            "--path",
            required=True,
            action="append",
            dest="paths",
            help="'<source_id>/<relative path>' — a file or folder of a source; repeatable",
        )

    serve_parser = subparsers.add_parser("serve", help="Run the aec-rag MCP server over stdio")
    serve_parser.add_argument("--project", required=True, type=Path)

    check_parser = subparsers.add_parser(
        "check-quotes", help="Check every verbatim quote in an answer read from stdin (UR26)"
    )
    check_parser.add_argument("--project", required=True, type=Path)

    wiki_parser = subparsers.add_parser(
        "wiki-init", help="Create the project's wiki skeleton (nothing existing is touched)"
    )
    wiki_parser.add_argument("--project", required=True, type=Path)

    args = parser.parse_args(argv)
    if args.command in ("graph-preview", "graph-add") and bool(args.paths) == args.rebuild:
        parser.error("give --path, or --rebuild without --path")

    try:
        if args.command == "check-quotes":
            # Байты, а не `sys.stdin.read()`: на Windows текстовый stdin
            # декодируется кодировкой консоли, и русский ответ приезжает
            # искажённым — сверять его с источником после этого бессмысленно.
            report = run_check_quotes(args.project, sys.stdin.buffer.read().decode("utf-8"))
        elif args.command == "wiki-init":
            report = run_wiki_init(args.project)
        elif args.command == "detach":
            report = run_detach(args.project, args.source)
        elif args.command == "status":
            report = run_status(args.project)
        elif args.command == "inventory":
            report = run_inventory(args.project)
        elif args.command == "duplicates":
            report = run_duplicates(args.project)
        elif args.command == "graph-export":
            report = run_graph_export(args.project, args.limit, args.document, args.view)
        elif args.command == "graph-preview":
            report = run_graph_preview(args.project, args.paths, args.kind, rebuild=args.rebuild)
        elif args.command == "graph-add":
            report = run_graph_add(args.project, args.paths, args.kind, rebuild=args.rebuild)
        elif args.command == "project-include":
            report = run_project_include(args.project, args.paths)
        elif args.command == "project-exclude":
            report = run_project_exclude(args.project, args.paths)
        elif args.command == "index-exclude":
            report = run_index_exclude(args.project, args.paths)
        elif args.command == "index-include":
            report = run_index_include(args.project, args.paths)
        elif args.command == "ingest":
            if args.rebuild:
                from aec_rag.rag_index import drop_index

                drop_index(_resolve_project_json(args.project).parent.parent)
            full = args.full or args.rebuild
            report = run_ingest(
                args.project, mode="full" if full else "incremental", paths=args.paths
            )
        elif args.command == "serve":
            run_serve(args.project)
            return 0
        else:
            report = run_scan(args.project)
    except ProjectConfigError as exc:
        print(f"aec-rag: {exc}", file=sys.stderr)
        return 1
    except ProjectPathError as exc:
        # A path outside the vault, the service folder, or one that is gone:
        # an answer the app shows as it is, not a crash.
        _print_fatal(exc)
        print(f"aec-rag: {exc}", file=sys.stderr)
        return 1
    except RagIndexError as exc:
        # The index refusing to open is a configuration answer, not a crash:
        # a changed embedding model, or a key that was never handed to us.
        _print_fatal(exc)
        print(f"aec-rag: {exc}", file=sys.stderr)
        return 1
    except sqlite3.OperationalError as exc:
        print(explain_operational_error(exc, getattr(args, "command", "")), file=sys.stderr)
        return 1
    except Exception as exc:
        # 3J.7: a run that cannot start (a refused key while the index measures
        # its width, say) says why as a code the app can word, not only as a
        # traceback in a log nobody reads.
        if getattr(args, "command", "") not in (
            "ingest",
            "graph-add",
            "project-exclude",
            "index-exclude",
        ):
            raise
        _print_fatal(exc)
        print(f"aec-rag: {type(exc).__name__}: {exc}", file=sys.stderr)
        return 1

    print(json.dumps(report))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
