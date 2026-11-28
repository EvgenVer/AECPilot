"""Level-1 ingest: parse → chunk → `index.db` + vectors (task 2.10).

Since task T93 (decision 0026) the vectors live in `index.db` too
(:mod:`aec_rag.vectors`), and level 1 no longer writes to LightRAG. LightRAG
holds only the documents a person put in the knowledge graph; a run opens it
(through ``graph``) only to take out a graph document whose file changed.

SPECIFICATION UR24 splits indexing in two. This is the first level and the one
that is always on: everything that got into the project is read, chunked and
made searchable, **without a single LLM call**. That is what makes indexing
everything affordable, and it covers every scenario in
docs/history/specs/qa-over-sources.md except the overview ones.

The second level — the knowledge graph — is opt-in per folder or file and lives
in :mod:`aec_rag.graph_scope`.

What a run does, in order:

1. drops the chunks of files that are gone (deleted, or their source detached);
2. takes the files whose content on disk differs from what the index consumed —
   the one comparison incrementality rests on (see :mod:`aec_rag.store`);
3. parses, chunks and stores each of them, one transaction per file, reporting
   progress as it goes;
4. recognises, page by page, the PDF pages that had no usable text layer
   (task 3H.14) — the second of the two speeds. A file is searchable after step
   3; its scanned pages join it one by one, and a stopped run resumes from the
   first page not yet done.

A file that fails is recorded and the run continues. One unreadable PDF in a
folder of two hundred must not cost the other hundred and ninety-nine their
index — and the failure is in the report, not in a log nobody reads.
"""

from __future__ import annotations

import sqlite3
from collections.abc import Awaitable, Callable, Iterable, Sequence
from dataclasses import dataclass, field
from pathlib import Path
from typing import TYPE_CHECKING, Any

from aec_rag.chunk import chunk_document
from aec_rag.errors import OCR_FAILED, SOURCE_DETACHED, UNSUPPORTED, classify
from aec_rag.lightrag_bridge import delete_document, document_id
from aec_rag.parse import (
    SUPPORTED_SUFFIXES,
    ParsedDocument,
    ParsedSegment,
    ParseError,
    parse_file,
    recognize_pages,
)
from aec_rag.store import (
    OcrWork,
    PendingFile,
    clear_file_error,
    finish_page,
    live_files,
    pending_files,
    pending_ocr,
    prune_removed,
    recognized_pages,
    record_file_error,
    set_pending_pages,
    store_chunks,
    store_page_chunks,
    unmark_ingested,
)
from aec_rag.vectors import embed_chunks, embed_rows, file_vectors, missing

if TYPE_CHECKING:
    from lightrag import LightRAG


@dataclass(frozen=True)
class Progress:
    """One step of a run, as the UI and the agent see it.

    ``done``/``total`` count files of the current pass. ``phase`` names the
    pass: ``text`` — the text layer and every non-PDF format, ``ocr`` —
    recognition of scanned pages (task 3H.15). In the ``ocr`` pass ``page`` is
    how many of the file's ``pages`` waiting for recognition are done; in the
    ``text`` pass ``pages`` is how many of the file's pages were left for it.
    """

    stage: str
    done: int
    total: int
    source_id: str = ""
    rel_path: str = ""
    chunks: int = 0
    error: str = ""
    phase: str = "text"
    page: int = 0
    pages: int = 0
    # Why, as a code from aec_rag.errors (task 3J.7) — the app words it in the
    # interface language; ``error`` keeps the library's own text.
    code: str = ""

    def as_dict(self) -> dict[str, Any]:
        return {
            "stage": self.stage,
            "done": self.done,
            "total": self.total,
            "source_id": self.source_id,
            "rel_path": self.rel_path,
            "chunks": self.chunks,
            "error": self.error,
            "phase": self.phase,
            "page": self.page,
            "pages": self.pages,
            "code": self.code,
        }


@dataclass
class IngestReport:
    files_total: int = 0
    files_ingested: int = 0
    files_skipped: int = 0
    files_failed: int = 0
    chunks: int = 0
    removed_chunks: int = 0
    pages_recognized: int = 0
    pages_failed: int = 0
    # The run was asked to stop and did, between two files or two pages
    # (task 3H.16). What it finished is stored; the next run continues.
    stopped: bool = False
    errors: list[dict[str, str]] = field(default_factory=list)

    def as_dict(self) -> dict[str, Any]:
        return {
            "files_total": self.files_total,
            "files_ingested": self.files_ingested,
            "files_skipped": self.files_skipped,
            "files_failed": self.files_failed,
            "chunks": self.chunks,
            "removed_chunks": self.removed_chunks,
            "pages_recognized": self.pages_recognized,
            "pages_failed": self.pages_failed,
            "stopped": self.stopped,
            "errors": self.errors,
        }


ProgressCallback = Callable[[Progress], None]
Parser = Callable[[Path], ParsedDocument]
# ``(path, pages)`` → ``(page, text or error)`` page by page — see
# :func:`aec_rag.parse.recognize_pages`. Injectable for the same reason as the
# parser: the tests check the bookkeeping, not the recognition model.
Recognizer = Callable[[Path, Sequence[int]], Iterable[tuple[int, "str | ParseError"]]]


# Opens the project's LightRAG (the knowledge graph) when a run needs it — only
# to take out a graph document whose file changed. ``None`` leaves the graph alone.
GraphOpener = Callable[[], Awaitable["LightRAG"]]


def _noop(_: Progress) -> None:
    return None


def _never() -> bool:
    return False


def resolve_path(roots: dict[str, str], file: PendingFile) -> Path | None:
    """Absolute path of a scanned file, or ``None`` if its source is gone."""
    root = roots.get(file.source_id)
    return None if root is None else Path(root) / file.rel_path


async def ingest(
    conn: sqlite3.Connection,
    embed: Any,
    roots: dict[str, str],
    *,
    mode: str = "incremental",
    source_ids: Sequence[str] | None = None,
    rel_paths: Sequence[str] | None = None,
    on_progress: ProgressCallback = _noop,
    parser: Parser | None = None,
    recognizer: Recognizer | None = None,
    max_chars: int | None = None,
    should_stop: Callable[[], bool] = _never,
    graph: GraphOpener | None = None,
) -> IngestReport:
    """Run a level-1 ingest over ``conn``'s scanned files.

    ``mode="full"`` re-reads every live file; ``"incremental"`` (the default)
    only the ones whose content changed since the index last consumed them.
    ``source_ids``/``rel_paths`` narrow the run further — that is how «index
    this folder» is expressed without inventing a second code path. The
    narrowing applies to both passes.

    ``embed`` is the embedding function (``rag_index.open_embedder``): texts in,
    one vector per text out.

    ``parser`` and ``recognizer`` are injectable so tests do not have to load
    Docling's or RapidOCR's models to check the bookkeeping around them.

    ``should_stop`` is asked before every file and after every recognised page
    (task 3H.16). Stopping there, rather than being killed anywhere, is what
    keeps the vector store whole: a process ended in the middle of writing it
    leaves a half-written file the next run cannot open.
    """
    report = IngestReport()

    # --8<-- [start:ingest_candidates]
    removed = prune_removed(conn)
    report.removed_chunks = removed
    if removed:
        on_progress(Progress(stage="pruned", done=removed, total=removed))

    def wanted(source_id: str, rel_path: str) -> bool:
        if source_ids is not None and source_id not in source_ids:
            return False
        return rel_paths is None or any(_under(rel_path, path) for path in rel_paths)

    candidates = live_files(conn) if mode == "full" else pending_files(conn)
    candidates = [file for file in candidates if wanted(file.source_id, file.rel_path)]

    report.files_total = len(candidates)
    on_progress(Progress(stage="started", done=0, total=report.files_total))
    # --8<-- [end:ingest_candidates]

    await _fill_missing_vectors(conn, embed, report, on_progress, should_stop)

    parse = parser or parse_file
    for done, file in enumerate(candidates, start=1):
        if should_stop():
            report.stopped = True
            break
        path = resolve_path(roots, file)
        if path is None:
            report.files_skipped += 1
            _fail(
                report,
                on_progress,
                file,
                done,
                "источник не подключён",
                code=SOURCE_DETACHED,
                skipped=True,
            )
            continue
        if path.suffix.lower() not in SUPPORTED_SUFFIXES:
            report.files_skipped += 1
            on_progress(
                Progress(
                    stage="skipped",
                    done=done,
                    total=report.files_total,
                    source_id=file.source_id,
                    rel_path=file.rel_path,
                    code=UNSUPPORTED,
                )
            )
            continue

        # Task 3J.9: the text layer is written whole, at the end of the file. A
        # run ended by force while a file is being read loses that file's work,
        # and the app can only say which one if the start was announced.
        on_progress(
            Progress(
                stage="reading",
                done=done - 1,
                total=report.files_total,
                source_id=file.source_id,
                rel_path=file.rel_path,
            )
        )
        try:
            count, waiting = await ingest_one(
                conn, embed, file, path, parse=parse, max_chars=max_chars, graph=graph
            )
        # Any failure of ONE file — a provider refusal included (3J.7): before,
        # an `openai` error was none of the four types caught here and took the
        # whole run down with it, the other files never reached.
        except Exception as exc:  # noqa: BLE001
            code, detail = classify(exc)
            report.files_failed += 1
            record_file_error(
                conn, file.source_id, file.rel_path, file.sha256, "index", code, detail
            )
            _fail(report, on_progress, file, done, detail, code=code)
            continue

        clear_file_error(conn, file.source_id, file.rel_path, "index")

        report.files_ingested += 1
        report.chunks += count
        on_progress(
            Progress(
                stage="file",
                done=done,
                total=report.files_total,
                source_id=file.source_id,
                rel_path=file.rel_path,
                chunks=count,
                pages=waiting,
            )
        )

    work = [item for item in pending_ocr(conn) if wanted(item.source_id, item.rel_path)]
    if work and not report.stopped:
        await _recognize(
            conn, embed, roots, work, report, on_progress, recognizer, max_chars, should_stop
        )

    on_progress(
        Progress(
            stage="stopped" if report.stopped else "finished",
            done=report.files_ingested,
            total=report.files_total,
        )
    )
    return report


def _under(rel_path: str, path: str) -> bool:
    """Is the file ``rel_path`` the file ``path`` or inside the folder ``path``?
    By segments, so «ЭОМ» does not pull in «ЭОМ-2»; an empty ``path`` is the
    whole source."""
    folder = path.strip("/")
    return not folder or rel_path == folder or rel_path.startswith(f"{folder}/")


async def _recognize(
    conn: sqlite3.Connection,
    embed: Any,
    roots: dict[str, str],
    work: list[OcrWork],
    report: IngestReport,
    on_progress: ProgressCallback,
    recognizer: Recognizer | None,
    max_chars: int | None,
    should_stop: Callable[[], bool] = _never,
) -> None:
    """The second pass: recognise the waiting pages, one page at a time."""
    recognize = recognizer or recognize_pages
    total = len(work)
    on_progress(
        Progress(
            stage="started",
            done=0,
            total=total,
            phase="ocr",
            pages=sum(len(item.pages) for item in work),
        )
    )
    for done, item in enumerate(work, start=1):
        path = resolve_path(roots, PendingFile(item.source_id, item.rel_path, item.sha256))
        if path is None or not path.is_file():
            continue
        for finished, (page, result) in enumerate(recognize(path, item.pages), start=1):
            base = dict(
                done=done,
                total=total,
                source_id=item.source_id,
                rel_path=item.rel_path,
                phase="ocr",
                page=finished,
                pages=len(item.pages),
            )
            if isinstance(result, Exception):
                finish_page(
                    conn, item.source_id, item.rel_path, item.sha256, page, error=str(result)
                )
                report.pages_failed += 1
                on_progress(Progress(stage="failed", error=str(result), code=OCR_FAILED, **base))
                continue

            segment = ParsedSegment(locator={"page": page}, markdown=result)
            parsed = ParsedDocument(doctype="pdf", markdown=result, segments=(segment,))
            chunks = (
                chunk_document(parsed)
                if max_chars is None
                else chunk_document(parsed, max_chars=max_chars)
            )
            ids = store_page_chunks(conn, item.source_id, item.rel_path, page, chunks)
            # A page's vectors join the file's: recognising one page never pays
            # for the embeddings of the rest of the file.
            await embed_chunks(conn, embed, ids)
            finish_page(conn, item.source_id, item.rel_path, item.sha256, page, text=result)
            report.pages_recognized += 1
            report.chunks += len(chunks)
            on_progress(Progress(stage="page", chunks=len(chunks), **base))
            if should_stop():
                report.stopped = True
                return


async def ingest_one(
    conn: sqlite3.Connection,
    embed: Any,
    file: PendingFile,
    path: Path,
    *,
    parse: Parser = parse_file,
    max_chars: int | None = None,
    graph: GraphOpener | None = None,
) -> tuple[int, int]:
    """Parse, chunk and index one file — the first pass.

    Returns how many chunks it produced and how many of its PDF pages wait for
    recognition. A page recognised before, at this same content, is folded in
    from ``index.db`` instead of waiting again: a full re-index or a rebuild for
    another embedding model costs embeddings, not another recognition.

    ``index.db`` is written first — it holds the locators, without which a
    vector is unciteable — and the vectors second. A failure in between
    un-marks the file, so an incremental run picks it up again instead of
    treating «rows present, vectors missing» as done forever. A chunk the file
    had before, unchanged, keeps its vector: a full re-ingest of an unchanged
    file must not pay for its embeddings twice.

    A file in the knowledge graph whose content changed leaves the graph here
    (through ``graph``), as it did when level 1 still wrote to LightRAG: the
    graph must not keep answering from the old edition. Its row in
    ``graph_documents`` stays at the old content, which is how the graph scope
    offers it again (``graph_scope.pending_for_scope``).
    """
    parsed = parse(path)
    waiting: list[int] = []
    if parsed.doctype == "pdf":
        known = recognized_pages(conn, file.source_id, file.rel_path, file.sha256)
        waiting = [page for page in parsed.pending_pages if page not in known]
        if known:
            parsed = ParsedDocument(
                doctype=parsed.doctype,
                markdown=parsed.markdown,
                segments=tuple(
                    ParsedSegment(locator=segment.locator, markdown=known[number])
                    if (number := int(segment.locator.get("page", 0))) in known
                    else segment
                    for segment in parsed.segments
                ),
                pending_pages=tuple(waiting),
            )
    chunks = (
        chunk_document(parsed) if max_chars is None else chunk_document(parsed, max_chars=max_chars)
    )
    await _leave_graph(conn, graph, file)
    # Read before `store_chunks` replaces the rows: the trigger takes a chunk's
    # vector with it (aec_rag.vectors).
    reuse = file_vectors(conn, file.source_id, file.rel_path)

    if not chunks:
        # A document with no extractable text still counts as consumed: without
        # this its sha256 stays pending and every run re-reads it forever.
        store_chunks(conn, file.source_id, file.rel_path, file.sha256, [])
        if parsed.doctype == "pdf":
            set_pending_pages(conn, file.source_id, file.rel_path, file.sha256, waiting)
        return 0, len(waiting)

    ids = store_chunks(conn, file.source_id, file.rel_path, file.sha256, chunks)
    if parsed.doctype == "pdf":
        set_pending_pages(conn, file.source_id, file.rel_path, file.sha256, waiting)
    try:
        await embed_chunks(conn, embed, ids, reuse)
    except Exception:
        unmark_ingested(conn, file.source_id, file.rel_path)
        raise
    return len(chunks), len(waiting)


async def _fill_missing_vectors(
    conn: sqlite3.Connection,
    embed: Any,
    report: IngestReport,
    on_progress: ProgressCallback,
    should_stop: Callable[[], bool],
) -> None:
    """Give a vector to every chunk of a consumed file that has none (T93 review).

    A file is marked consumed together with its rows, and its vectors follow; a
    process ended in between (the app closed, the agent session ended, power
    lost) or a stopped rebuild for another model leaves a file findable only by
    exact words — and since its content did not change, no later run would read
    it again. So every run starts by closing such gaps, and the one-time move of
    a 0.1 index finishes here what it could not carry over. Progress is in
    chunks (phase ``vectors``). A failure is recorded and the run goes on: the
    files waiting for this run must not wait on a gap in others.
    """
    gap = missing(conn)
    if not gap or should_stop():
        return

    def note(done: int, total: int) -> None:
        on_progress(Progress(stage="vectors", done=done, total=total, phase="vectors"))

    try:
        finished = await embed_rows(conn, embed, gap, on_batch=note, should_stop=should_stop)
    except Exception as exc:  # noqa: BLE001 — a provider refusal must not end the run
        code, detail = classify(exc)
        report.errors.append({"source_id": "", "rel_path": "", "error": detail, "code": code})
        return
    if not finished:
        report.stopped = True


async def _leave_graph(
    conn: sqlite3.Connection, graph: GraphOpener | None, file: PendingFile
) -> None:
    """Take ``file`` out of the knowledge graph if it is there at other content."""
    if graph is None:
        return
    row = conn.execute(
        "SELECT sha256 FROM graph_documents WHERE source_id = ? AND rel_path = ?",
        (file.source_id, file.rel_path),
    ).fetchone()
    if row is None or row[0] == file.sha256:
        return
    # Level 1 does not depend on the graph: a graph that cannot be opened, or a
    # delete it refuses, is recorded under the graph stage and the file is still
    # indexed for search.
    try:
        await delete_document(await graph(), document_id(file.source_id, file.rel_path))
    except Exception as exc:  # noqa: BLE001
        code, detail = classify(exc)
        record_file_error(conn, file.source_id, file.rel_path, file.sha256, "graph", code, detail)


def _fail(
    report: IngestReport,
    on_progress: ProgressCallback,
    file: PendingFile,
    done: int,
    message: str,
    *,
    code: str,
    skipped: bool = False,
) -> None:
    report.errors.append(
        {"source_id": file.source_id, "rel_path": file.rel_path, "error": message, "code": code}
    )
    on_progress(
        Progress(
            stage="skipped" if skipped else "failed",
            done=done,
            total=report.files_total,
            source_id=file.source_id,
            rel_path=file.rel_path,
            error=message,
            code=code,
        )
    )
