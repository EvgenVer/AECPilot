"""Задача T92 (AC19, решение 0026): замер индекса «до» и «после» переезда на диск.

Что мерим — то, что держит индекс в памяти и во сколько обходится:

- **объём** — `synth` строит во временной папке проект из синтетических документов
  (по умолчанию 50 000 фрагментов) обычным путём программы: скан, нарезка, `ingest`
  уровня 1. Векторы — заглушечные хеш-эмбеддинги 1024 измерений (ширина bge-m3):
  памяти и времени всё равно, что в векторе, а модель на 50 000 фрагментов — час работы;
- **память и время** — `measure` открывает проект в свежем процессе, как его
  открывает сервер `aec-rag` (в T92 — `rag_index.open_index` + `db.open_index`, с T93 —
  `rag_index.open_embedder` + `db.open_index` + проверка формата), и делает
  запросы через `server.search_chunks`. Каждый повтор — отдельный процесс, чтобы
  прошлый замер не оставлял память; повторов по умолчанию три;
- **качество** — `retrieval` индексирует документы `eval/samples/project` и фикстуру
  `injection-probe.csv` во временный проект локальной bge-m3 (llama-server, как в
  `eval/embedding_bench.py`) и задаёт вопросы `eval/qa_dataset.yaml` с известным
  источником через `search_chunks`. Модель чата не вызывается. Попадание — фрагмент из
  ожидаемого файла (и страницы, если она указана) среди первых k. Векторы кэшируются по
  хешу текста в `eval/.index-bench-cache/` (не в git): замер «после» получает те же
  векторы и сравнивает хранилище, а не округления модели.

Ничего не уходит в сеть, данные владельца не трогаются: всё пишется в `--workdir`
(по умолчанию `%TEMP%/aecpilot-index-bench`), и `clean` удаляет только её.

    .venv/Scripts/python.exe eval/index_bench.py all --engine <llama-server.exe> \
        --model <bge-m3-q8_0.gguf> --out eval/reports/index-on-disk-before.json
"""

from __future__ import annotations

import argparse
import asyncio
import hashlib
import json
import os
import random
import shutil
import socket
import sqlite3
import statistics
import subprocess
import sys
import tempfile
import time
import urllib.request
from pathlib import Path
from typing import Any

ROOT = Path(__file__).resolve().parent
REPO_ROOT = ROOT.parent
sys.path.insert(0, str(ROOT))
sys.path.insert(0, str(REPO_ROOT / "mcp" / "aec_rag" / "src"))

from embedding_bench import questions  # noqa: E402
from load_check import QUERIES, resident_mb  # noqa: E402

DIM = 1024
HASH_MODEL = "bench-hash-1024"
LOCAL_MODEL = "bge-m3"
MARKER = ".index-bench"  # `clean` удаляет только папку с этой меткой
DEFAULT_WORKDIR = Path(tempfile.gettempdir()) / "aecpilot-index-bench"
CACHE = ROOT / ".index-bench-cache" / "embeddings.db"
SAMPLES = ROOT / "samples" / "project"
FIXTURES = ROOT / "fixtures"
# Срез текста перед моделью: окно сервера — 8192 токена. Фрагмент индекса — до
# 2000 знаков, длиннее бывает только таблица; сколько срезано — в отчёте.
EMBED_MAX_CHARS = 8000


# --- эмбеддинги -----------------------------------------------------------------


def hash_vector(text: str):
    """Детерминированный единичный вектор из хеша текста — заглушка модели."""
    import numpy as np

    seed = int.from_bytes(hashlib.sha256(text.encode("utf-8")).digest()[:8], "little")
    vector = np.random.default_rng(seed).standard_normal(DIM).astype(np.float32)
    return vector / np.linalg.norm(vector)


def hash_embedding_func():
    import numpy as np
    from lightrag.utils import EmbeddingFunc

    async def embed(texts: list[str], **_: Any):
        return np.stack([hash_vector(text) for text in texts])

    return EmbeddingFunc(embedding_dim=DIM, max_token_size=8192, model_name=HASH_MODEL, func=embed)


class VectorCache:
    """Векторы bge-m3 по sha256 текста; промах — запрос к локальному llama-server."""

    def __init__(self, path: Path, port: int | None) -> None:
        path.parent.mkdir(parents=True, exist_ok=True)
        self.conn = sqlite3.connect(path)
        self.conn.execute("CREATE TABLE IF NOT EXISTS v (key TEXT PRIMARY KEY, vec BLOB)")
        self.port = port
        self.misses = 0
        self.truncated = 0

    def get(self, text: str):
        import numpy as np

        key = hashlib.sha256(f"{LOCAL_MODEL}\0{text}".encode()).hexdigest()
        row = self.conn.execute("SELECT vec FROM v WHERE key = ?", (key,)).fetchone()
        if row is not None:
            return np.frombuffer(row[0], dtype=np.float32)
        if self.port is None:
            raise RuntimeError("вектора нет в кэше, а сервер модели не запущен (--engine/--model)")
        if len(text) > EMBED_MAX_CHARS:
            self.truncated += 1
        body = json.dumps({"input": [text[:EMBED_MAX_CHARS]], "model": "m"}).encode()
        request = urllib.request.Request(
            f"http://127.0.0.1:{self.port}/v1/embeddings",
            data=body,
            headers={"Content-Type": "application/json"},
        )
        with urllib.request.urlopen(request, timeout=600) as answer:
            vector = np.asarray(json.load(answer)["data"][0]["embedding"], dtype=np.float32)
        vector = vector / np.linalg.norm(vector)
        self.conn.execute("INSERT OR REPLACE INTO v VALUES (?, ?)", (key, vector.tobytes()))
        self.conn.commit()
        self.misses += 1
        return vector


def cached_embedding_func(cache: VectorCache):
    import numpy as np
    from lightrag.utils import EmbeddingFunc

    async def embed(texts: list[str], **_: Any):
        # Синхронно и по одному: сервер модели обслуживает один запрос за раз.
        return np.stack([cache.get(text) for text in texts])

    return EmbeddingFunc(embedding_dim=DIM, max_token_size=8192, model_name=LOCAL_MODEL, func=embed)


def free_port() -> int:
    with socket.socket() as sock:
        sock.bind(("127.0.0.1", 0))
        return sock.getsockname()[1]


class LocalModel:
    """llama-server с bge-m3 на время замера; гасится в любом случае."""

    def __init__(self, engine: Path, model: Path) -> None:
        self.port = free_port()
        self.process = subprocess.Popen(
            [
                str(engine),
                "-m",
                str(model),
                "--embeddings",
                "--host",
                "127.0.0.1",
                "--port",
                str(self.port),
                "-c",
                "8192",
                "-b",
                "8192",
                "-ub",
                "8192",
                "-np",
                "1",
            ],
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
        )

    def __enter__(self) -> LocalModel:
        deadline = time.perf_counter() + 300
        while True:
            try:
                with urllib.request.urlopen(f"http://127.0.0.1:{self.port}/health", timeout=5):
                    return self
            except OSError:
                pass
            if time.perf_counter() > deadline or self.process.poll() is not None:
                self.__exit__()
                raise RuntimeError("сервер модели не поднялся")
            time.sleep(1)

    def __exit__(self, *_: Any) -> None:
        self.process.terminate()
        try:
            self.process.wait(timeout=30)
        except subprocess.TimeoutExpired:
            self.process.kill()


# --- проекты --------------------------------------------------------------------


def make_vault(vault: Path, model: str, sources: dict[str, Path]) -> Path:
    project_json = vault / ".aecpilot" / "project.json"
    project_json.parent.mkdir(parents=True, exist_ok=True)
    project_json.write_text(
        json.dumps(
            {
                "schema_version": 1,
                "name": vault.name,
                "settings": {"embedding_model": model},
                "sources": [{"id": key, "root_path": str(path)} for key, path in sources.items()],
            },
            ensure_ascii=False,
            indent=2,
        ),
        encoding="utf-8",
    )
    return project_json


async def ingest_vault(vault: Path, embedding_func, recognizer=None) -> dict[str, Any]:
    from aec_rag.__main__ import run_scan
    from aec_rag.db import open_index as open_db
    from aec_rag.ingest import ingest
    from aec_rag.project_config import parse_project_config
    from aec_rag.rag_index import load_settings, open_embedder

    project_json = vault / ".aecpilot" / "project.json"
    run_scan(project_json)
    roots = {root.id: root.root_path for root in parse_project_config(project_json)}
    conn = open_db(project_json.parent / "index.db")
    try:
        # Since T93 level 1 needs only the embedding function (no LightRAG).
        embed = await open_embedder(
            vault, load_settings(project_json), embedding_func=embedding_func
        )
        last = {"at": time.perf_counter()}
        per_file: list[float] = []

        def note(progress) -> None:
            if progress.stage in ("file", "failed"):
                now = time.perf_counter()
                per_file.append(now - last["at"])
                last["at"] = now
                print(
                    f"   [{progress.done}/{progress.total}] {progress.stage} {progress.rel_path} "
                    f"({progress.chunks} фрагм., {per_file[-1]:.1f} с) {progress.error or ''}",
                    flush=True,
                )

        started = time.perf_counter()
        report = await ingest(
            conn, embed, roots, mode="full", on_progress=note, recognizer=recognizer
        )
        seconds = time.perf_counter() - started
    finally:
        conn.close()
    result = report.as_dict()
    result["seconds"] = round(seconds, 1)
    result["file_seconds"] = (
        {"first": round(per_file[0], 1), "last": round(per_file[-1], 1)} if per_file else {}
    )
    return result


WORDS = (
    "бетон арматура фундамент плита перекрытие колонна стена кровля фасад гидроизоляция "
    "утеплитель вентиляция отопление водоснабжение канализация электроснабжение щит кабель "
    "лестница лифт пожарный выход класс марка прочность нагрузка давление температура "
    "проект раздел том чертёж спецификация ведомость расчёт испытание обследование грунт "
    "свая котлован отметка ось пролёт шаг толщина ширина высота площадь объём мощность "
    "категория надёжность система установка оборудование насос вентилятор клапан задвижка"
).split()


def synth_text(rng: random.Random, chars: int) -> str:
    words: list[str] = []
    size = 0
    while size < chars:
        word = rng.choice(WORDS)
        if rng.random() < 0.12:
            word = f"{word} {rng.randint(1, 900)}"
        words.append(word)
        size += len(word) + 1
    sentences = [" ".join(words[i : i + 14]).capitalize() + "." for i in range(0, len(words), 14)]
    return " ".join(sentences)


def write_synth_docs(docs: Path, chunks: int, files: int, seed: int) -> int:
    """`files` документов Markdown; раздел под заголовком — один фрагмент нарезчика."""
    rng = random.Random(seed)
    docs.mkdir(parents=True, exist_ok=True)
    per_file = chunks // files
    for number in range(files):
        sections = [f"# Том {number + 1}"]
        for section in range(per_file):
            sections.append(f"## Раздел {number + 1}.{section + 1}")
            sections.append(synth_text(rng, rng.randint(900, 1700)))
        (docs / f"том-{number + 1:03d}.md").write_text(
            "\n\n".join(sections) + "\n", encoding="utf-8"
        )
    return per_file * files


def vault_contents(vault: Path) -> dict[str, Any]:
    db = vault / ".aecpilot" / "index.db"
    conn = sqlite3.connect(db)
    try:
        chunks, characters = conn.execute(
            "SELECT count(*), coalesce(sum(length(text)), 0) FROM chunks"
        ).fetchone()
    finally:
        conn.close()
    files = {
        str(path.relative_to(vault / ".aecpilot")).replace("\\", "/"): round(
            path.stat().st_size / 1048576, 1
        )
        for path in sorted((vault / ".aecpilot").rglob("*"))
        if path.is_file() and path.stat().st_size > 1048576 // 10
    }
    return {
        "chunks": chunks,
        "characters": characters,
        "index_mb": round(
            sum(p.stat().st_size for p in (vault / ".aecpilot").rglob("*") if p.is_file())
            / 1048576,
            1,
        ),
        "files_mb": files,
    }


def prepare_workdir(workdir: Path) -> None:
    workdir.mkdir(parents=True, exist_ok=True)
    (workdir / MARKER).write_text("aecpilot eval/index_bench.py\n", encoding="utf-8")


def cmd_synth(args) -> dict[str, Any]:
    prepare_workdir(args.workdir)
    base = args.workdir / f"synth-{args.chunks}"
    vault = base / "vault"
    if (vault / ".aecpilot" / "index.db").is_file() and not args.rebuild:
        print(f"synth: {vault} уже построен", flush=True)
        return {"vault": str(vault), **vault_contents(vault)}
    if base.exists():
        shutil.rmtree(base)
    planned = write_synth_docs(base / "docs", args.chunks, args.files, args.seed)
    make_vault(vault, HASH_MODEL, {"synth": base / "docs"})
    print(f"synth: {planned} фрагментов в {args.files} документах → {vault}", flush=True)
    report = asyncio.run(ingest_vault(vault, hash_embedding_func()))
    return {"vault": str(vault), "ingest": report, **vault_contents(vault)}


# --- замер в свежем процессе -----------------------------------------------------


async def measure_once(vault: Path, queries: list[str], top_k: int) -> dict[str, Any]:
    # Библиотеки грузятся до точки отсчёта: мерим индекс, а не import.
    import lightrag  # noqa: F401
    from aec_rag.db import open_index as open_db
    from aec_rag.index_format import upgrade
    from aec_rag.rag_index import load_settings, open_embedder
    from aec_rag.server import search_chunks

    project_json = vault / ".aecpilot" / "project.json"
    settings = load_settings(project_json)
    if settings.embedding_model == HASH_MODEL:
        embedding_func = hash_embedding_func()
    else:
        # Векторы запросов положил в кэш `retrieval`; модель здесь не запускается.
        embedding_func = cached_embedding_func(VectorCache(CACHE, None))
    before = resident_mb()
    started = time.perf_counter()
    # What the server does on its first search since T93 (`RagServer.embedder`):
    # the embedding function, index.db and the format check — no LightRAG.
    embed = await open_embedder(vault, settings, embedding_func=embedding_func)
    conn = open_db(project_json.parent / "index.db")
    upgrade(conn, vault, embed.embedding_dim)
    open_seconds = time.perf_counter() - started
    opened = resident_mb()

    latencies: list[float] = []
    try:
        for query in queries:
            started = time.perf_counter()
            await search_chunks(conn, embed, query, top_k=top_k)
            latencies.append(time.perf_counter() - started)
    finally:
        conn.close()
    queried = resident_mb()
    return {
        "open_s": open_seconds,
        "rss_before_mb": before,
        "rss_opened_mb": opened,
        "rss_queried_mb": queried,
        "query_ms": [round(value * 1000, 2) for value in latencies],
    }


def cmd_measure_once(args) -> None:
    queries = json.loads(args.queries)
    print(json.dumps(asyncio.run(measure_once(args.vault, queries, args.top_k))))


def measure(vault: Path, queries: list[str], repeat: int, top_k: int = 10) -> dict[str, Any]:
    runs = []
    for attempt in range(repeat):
        output = subprocess.run(
            [
                sys.executable,
                str(Path(__file__).resolve()),
                "_measure-once",
                "--vault",
                str(vault),
                "--queries",
                json.dumps(queries, ensure_ascii=False),
                "--top-k",
                str(top_k),
            ],
            capture_output=True,
            text=True,
            encoding="utf-8",
            check=True,
        )
        run = json.loads(output.stdout.strip().splitlines()[-1])
        print(
            f"   повтор {attempt + 1}: открытие {run['open_s']:.2f} с, "
            f"память +{run['rss_queried_mb'] - run['rss_before_mb']:.0f} МиБ",
            flush=True,
        )
        runs.append(run)

    def med(values: list[float], digits: int = 1) -> float:
        return round(statistics.median(values), digits)

    # Первый запрос в процессе платит за прогрев (FTS, кэш страниц) — показан отдельно.
    warm = [value for run in runs for value in run["query_ms"][1:]]
    first = [run["query_ms"][0] for run in runs]
    return {
        "vault": str(vault),
        **vault_contents(vault),
        "repeat": repeat,
        "queries": len(queries),
        "open_s": med([run["open_s"] for run in runs], 2),
        "open_s_runs": [round(run["open_s"], 2) for run in runs],
        "memory_mb": {
            "before_open": med([run["rss_before_mb"] for run in runs]),
            "after_open": med([run["rss_opened_mb"] for run in runs]),
            "after_queries": med([run["rss_queried_mb"] for run in runs]),
            "index_cost": med([run["rss_queried_mb"] - run["rss_before_mb"] for run in runs]),
            "index_cost_runs": [
                round(run["rss_queried_mb"] - run["rss_before_mb"], 1) for run in runs
            ],
        },
        "query_ms": {
            "first_median": med(first),
            "median": med(warm),
            "p95": round(sorted(warm)[int(len(warm) * 0.95) - 1], 1),
            "max": round(max(warm), 1),
        },
    }


def cmd_measure(args) -> dict[str, Any]:
    return measure(args.vault, QUERIES * args.rounds, args.repeat)


# --- качество поиска -----------------------------------------------------------


def no_ocr(_path, _pages):
    """Распознавание сканов не запускается: оно не меняется переездом индекса и
    стоит часы. Страницы без текстового слоя остаются ждать — и «до», и «после»."""
    return iter(())


def is_hit(found: dict[str, Any], targets: list[tuple[str, int | None]]) -> bool:
    name = str(found["rel_path"]).replace("\\", "/").split("/")[-1]
    page = (found.get("locator") or {}).get("page")
    return any(
        name == want and (want_page is None or page == want_page) for want, want_page in targets
    )


async def ask_questions(vault: Path, qs: list[dict], cache: VectorCache) -> dict[str, Any]:
    from aec_rag.db import open_index as open_db
    from aec_rag.rag_index import load_settings, open_embedder
    from aec_rag.server import search_chunks
    from aec_rag.vectors import nearest

    project_json = vault / ".aecpilot" / "project.json"
    embed = await open_embedder(
        vault, load_settings(project_json), embedding_func=cached_embedding_func(cache)
    )
    conn = open_db(project_json.parent / "index.db")
    chunk_id_of = dict(conn.execute("SELECT id, chunk_id FROM chunks").fetchall())
    per_question = []
    try:
        for q in qs:
            found = await search_chunks(conn, embed, q["question"], top_k=10)
            # The vector half alone, for a direct comparison with T92's NanoVectorDB.
            vector = [
                chunk_id_of[rowid]
                for rowid, _ in nearest(conn, (await embed([q["question"]]))[0], 10)
            ]
            ranks = [i for i, item in enumerate(found) if is_hit(item, q["targets"])]
            per_question.append(
                {
                    "id": q["id"],
                    "first_hit": ranks[0] + 1 if ranks else None,
                    "hybrid": [
                        "|".join(
                            (
                                item["rel_path"],
                                json.dumps(item.get("locator") or {}, ensure_ascii=False),
                                item["match"],
                            )
                        )
                        for item in found
                    ],
                    "vector_chunk_ids": vector,
                }
            )
    finally:
        conn.close()

    n = len(per_question)
    firsts = [item["first_hit"] for item in per_question]
    return {
        "questions": n,
        "hit@1": round(sum(1 for f in firsts if f == 1) / n, 3),
        "hit@5": round(sum(1 for f in firsts if f is not None and f <= 5) / n, 3),
        "hit@10": round(sum(1 for f in firsts if f is not None) / n, 3),
        "mrr@10": round(sum(1 / f for f in firsts if f is not None) / n, 3),
        "per_question": per_question,
    }


def cmd_retrieval(args) -> dict[str, Any]:
    prepare_workdir(args.workdir)
    vault = args.workdir / "qa" / "vault"
    qs = questions()
    model = LocalModel(args.engine, args.model) if args.engine and args.model else None
    try:
        if model:
            model.__enter__()
        cache = VectorCache(CACHE, model.port if model else None)
        built = None
        if not (vault / ".aecpilot" / "index.db").is_file() or args.rebuild:
            if vault.exists():
                shutil.rmtree(vault)
            make_vault(vault, LOCAL_MODEL, {"samples": SAMPLES, "fixtures": FIXTURES})
            print(f"retrieval: индексация {SAMPLES.name} и фикстур локальной bge-m3…", flush=True)
            os.environ.setdefault("EMBEDDING_TIMEOUT", "3600")  # CPU: ~1 фрагмент в секунду
            built = asyncio.run(
                ingest_vault(vault, cached_embedding_func(cache), recognizer=no_ocr)
            )
        for query in QUERIES:  # для `measure` этого проекта, который модель не запускает
            cache.get(query)
        result = asyncio.run(ask_questions(vault, qs, cache))
        result["embedded_now"] = cache.misses
        result["truncated_for_model"] = cache.truncated
        if built:
            result["ingest"] = built
    finally:
        if model:
            model.__exit__()
    print(
        f"retrieval: hit@1 {result['hit@1']}, hit@5 {result['hit@5']}, mrr@10 {result['mrr@10']}",
        flush=True,
    )
    result["measure"] = measure(vault, QUERIES * args.rounds, args.repeat)
    return {"vault": str(vault), **result}


def cmd_all(args) -> dict[str, Any]:
    report: dict[str, Any] = {
        "task": args.task,
        "date": time.strftime("%Y-%m-%d"),
        "python": sys.version.split()[0],
        "synth": {},
    }
    for chunks in args.sizes:
        args.chunks = chunks
        built = cmd_synth(args)
        print(f"measure: synth-{chunks}", flush=True)
        report["synth"][str(chunks)] = {
            "build": built,
            "measure": measure(Path(built["vault"]), QUERIES * args.rounds, args.repeat),
        }
    report["retrieval"] = cmd_retrieval(args)
    return report


def cmd_clean(args) -> dict[str, Any]:
    if not (args.workdir / MARKER).is_file():
        raise SystemExit(f"clean: {args.workdir} создана не этим скриптом — не удаляю")
    shutil.rmtree(args.workdir)
    return {"removed": str(args.workdir)}


def main(argv: list[str] | None = None) -> int:
    sys.stdout.reconfigure(encoding="utf-8")  # консоль Windows — cp1251
    parser = argparse.ArgumentParser(prog="index_bench")
    sub = parser.add_subparsers(dest="command", required=True)

    def common(p, *, model: bool = False) -> None:
        p.add_argument("--workdir", type=Path, default=DEFAULT_WORKDIR)
        p.add_argument(
            "--repeat", type=int, default=3, help="Повторов замера, каждый в своём процессе"
        )
        p.add_argument("--rounds", type=int, default=4, help="Сколько раз задать набор запросов")
        p.add_argument("--rebuild", action="store_true")
        p.add_argument("--out", type=Path)
        if model:
            p.add_argument("--engine", type=Path, help="llama-server.exe (llama.cpp b11671)")
            p.add_argument("--model", type=Path, help="bge-m3-q8_0.gguf")

    p = sub.add_parser("synth", help="Синтетический проект")
    common(p)
    p.add_argument("--chunks", type=int, default=50000)
    p.add_argument("--files", type=int, default=50)
    p.add_argument("--seed", type=int, default=92)
    p.set_defaults(run=cmd_synth)

    p = sub.add_parser("measure", help="Память и время открытия готового проекта")
    common(p)
    p.add_argument("--vault", type=Path, required=True)
    p.set_defaults(run=cmd_measure)

    p = sub.add_parser("retrieval", help="Выдача поиска на вопросах aec-qa")
    common(p, model=True)
    p.set_defaults(run=cmd_retrieval)

    p = sub.add_parser("all", help="Синтетика нескольких размеров, замер и выдача")
    common(p, model=True)
    p.add_argument("--sizes", type=int, nargs="+", default=[10000, 50000])
    p.add_argument("--task", default="T95", help="Чей это замер (в отчёте)")
    p.add_argument("--files", type=int, default=50)
    p.add_argument("--seed", type=int, default=92)
    p.set_defaults(run=cmd_all)

    p = sub.add_parser("clean", help="Удалить рабочую папку замера")
    p.add_argument("--workdir", type=Path, default=DEFAULT_WORKDIR)
    p.add_argument("--out", type=Path)
    p.set_defaults(run=cmd_clean)

    p = sub.add_parser("_measure-once")
    p.add_argument("--vault", type=Path, required=True)
    p.add_argument("--queries", required=True)
    p.add_argument("--top-k", type=int, default=10)
    p.set_defaults(run=None)

    args = parser.parse_args(argv)
    if args.command == "_measure-once":
        cmd_measure_once(args)
        return 0
    result = args.run(args)
    text = json.dumps(result, ensure_ascii=False, indent=2)
    print(text)
    if args.out:
        args.out.write_text(text + "\n", encoding="utf-8")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
