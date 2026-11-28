"""Задача T95 (AC19, решение 0026): граф LightRAG — файлы против `lightrag.db`.

`index_bench.py` мерит уровень 1 (поиск по `index.db`). Здесь — второй уровень:
сколько памяти и времени стоит открыть граф и задать ему один вопрос, когда он лежит
в файлах LightRAG (JSON KV, NanoVectorDB, graphml — так было до T94) и когда в
`lightrag.db` (T94). Обе стороны — один и тот же синтетический граф: файлы строятся
штатными библиотеками LightRAG, а `lightrag.db` — разовым переносом из этих файлов
(`rag_index.carry_graph_files`), так что заодно измерены время и пиковая память
переноса.

Сюда же — пиковая память разового переноса уровня 1 из 0.1 (`vdb_chunks.json`
читается целиком; пункт техдолга ревью T93): по векторам синтетического проекта
`index_bench.py synth` пишется файл 0.1 и переносится в свежем процессе.

Модель не вызывается: векторы — случайные единичные, ширина bge-m3. Всё пишется в
`--workdir` (по умолчанию `%TEMP%/aecpilot-index-bench`), каждый замер — свежий процесс.

    .venv/Scripts/python.exe eval/graph_bench.py all --entities 10000 50000 \
        --level1-vault <workdir>/synth-50000/vault --out eval/reports/index-on-disk-graph.json
"""

from __future__ import annotations

import argparse
import asyncio
import ctypes
import json
import os
import random
import shutil
import statistics
import subprocess
import sys
import time
from pathlib import Path
from typing import Any

ROOT = Path(__file__).resolve().parent
sys.path.insert(0, str(ROOT))
sys.path.insert(0, str(ROOT.parent / "mcp" / "aec_rag" / "src"))

from index_bench import DEFAULT_WORKDIR, DIM, HASH_MODEL, MARKER, hash_embedding_func  # noqa: E402
from load_check import _MemoryCounters, resident_mb  # noqa: E402

WORDS = (
    "плита колонна ростверк свая бетон арматура нагрузка прогиб расчёт отметка ось "
    "перекрытие стена фундамент узел анкеровка грунт суглинок защитный слой класс марка"
).split()


def peak_mb() -> float:
    counters = _MemoryCounters()
    counters.cb = ctypes.sizeof(_MemoryCounters)
    ctypes.windll.kernel32.GetCurrentProcess.restype = ctypes.c_void_p
    handle = ctypes.windll.kernel32.GetCurrentProcess()
    function = ctypes.windll.kernel32.K32GetProcessMemoryInfo
    function.argtypes = [ctypes.c_void_p, ctypes.POINTER(_MemoryCounters), ctypes.c_ulong]
    function(handle, ctypes.byref(counters), counters.cb)
    return counters.PeakWorkingSetSize / 1048576


def text(rng: random.Random, words: int) -> str:
    return " ".join(rng.choice(WORDS) for _ in range(words))


def unit_vectors(rng, count: int):
    import numpy as np

    matrix = np.random.default_rng(rng.randrange(2**32)).standard_normal((count, DIM))
    matrix /= np.linalg.norm(matrix, axis=1, keepdims=True)
    return matrix.astype(np.float32)


def build_legacy_graph(vault: Path, entities: int, seed: int) -> dict[str, Any]:
    """LightRAG's files for a graph of ``entities`` entities, 1.5 relations per
    entity, one document per 50 entities — written with LightRAG's libraries."""
    import networkx as nx
    from aec_rag.db import open_index as open_db
    from aec_rag.rag_index import index_dir, workspace_of
    from index_bench import make_vault
    from lightrag.utils import compute_mdhash_id
    from nano_vectordb import NanoVectorDB

    rng = random.Random(seed)
    make_vault(vault, HASH_MODEL, {})
    open_db(vault / ".aecpilot" / "index.db").close()
    folder = index_dir(vault) / workspace_of(vault)
    folder.mkdir(parents=True, exist_ok=True)

    documents = max(1, entities // 50)
    doc_ids = [f"doc-{i:032x}" for i in range(documents)]
    chunks = {
        f"{doc_ids[i % documents]}-c{i}": {
            "content": text(rng, 120),
            "full_doc_id": doc_ids[i % documents],
            "chunk_order_index": i // documents,
            "tokens": 200,
            "file_path": f"синтетика › {i % documents}.pdf",
        }
        for i in range(entities // 5)
    }
    chunk_keys = list(chunks)
    graph = nx.Graph()
    names = [f"Сущность {i} {rng.choice(WORDS)}" for i in range(entities)]
    for name in names:
        graph.add_node(
            name,
            entity_id=name,
            entity_type=rng.choice(["Конструкция", "Материал", "Нагрузка", "Параметр"]),
            description=text(rng, 50),
            source_id="<SEP>".join(rng.sample(chunk_keys, 2)),
            file_path="синтетика",
            created_at=1,
        )
    relations = []
    for _ in range(entities * 3 // 2):
        a, b = rng.sample(names, 2)
        graph.add_edge(
            a,
            b,
            weight=1.0,
            description=text(rng, 30),
            keywords=text(rng, 3),
            source_id=rng.choice(chunk_keys),
            file_path="синтетика",
            created_at=1,
        )
    nx.write_graphml(graph, folder / "graph_chunk_entity_relation.graphml")
    relations = list(graph.edges())

    for namespace, rows, matrix in (
        (
            "entities",
            [
                {
                    "__id__": compute_mdhash_id(name, prefix="ent-"),
                    "entity_name": name,
                    "content": f"{name}\n{graph.nodes[name]['description']}",
                    "source_id": graph.nodes[name]["source_id"],
                    "file_path": "синтетика",
                }
                for name in names
            ],
            unit_vectors(rng, len(names)),
        ),
        (
            "relationships",
            [
                {
                    "__id__": compute_mdhash_id(a + b, prefix="rel-"),
                    "src_id": a,
                    "tgt_id": b,
                    "content": graph.edges[a, b]["description"],
                    "source_id": graph.edges[a, b]["source_id"],
                    "file_path": "синтетика",
                }
                for a, b in relations
            ],
            unit_vectors(rng, len(relations)),
        ),
        (
            "chunks",
            [
                {"__id__": key, "content": value["content"], "full_doc_id": value["full_doc_id"]}
                for key, value in chunks.items()
            ],
            unit_vectors(rng, len(chunks)),
        ),
    ):
        database = NanoVectorDB(DIM, storage_file=str(folder / f"vdb_{namespace}.json"))
        for row, vector in zip(rows, matrix, strict=True):
            row["__vector__"] = vector
        database.upsert(rows)
        database.save()

    def kv(namespace: str, rows: dict[str, Any]) -> None:
        (folder / f"kv_store_{namespace}.json").write_text(
            json.dumps(rows, ensure_ascii=False), encoding="utf-8"
        )

    kv("text_chunks", chunks)
    kv("full_docs", {d: {"content": text(rng, 400), "file_path": d} for d in doc_ids})
    kv(
        "doc_status",
        {
            d: {
                "status": "processed",
                "content_summary": "",
                "content_length": 1,
                "chunks_count": 1,
                "chunks_list": [k for k in chunk_keys if k.startswith(d)],
                "file_path": d,
                "created_at": "2026-11-27",
                "updated_at": "2026-11-27",
                "metadata": {"process_options": ""},
            }
            for d in doc_ids
        },
    )
    kv(
        "llm_response_cache",
        {f"default:extract:{i:032x}": {"return": text(rng, 200)} for i in range(len(chunks))},
    )
    size = sum(p.stat().st_size for p in folder.iterdir() if p.is_file())
    return {
        "entities": entities,
        "relations": len(relations),
        "documents": documents,
        "chunks": len(chunks),
        "files_mb": round(size / 1048576, 1),
        "probe": names[len(names) // 2],
    }


# --- замеры в свежем процессе -------------------------------------------------------


async def once(vault: Path, mode: str, probe: str) -> dict[str, Any]:
    import lightrag  # noqa: F401 — библиотеки до точки отсчёта
    import networkx  # noqa: F401
    from aec_rag.rag_index import (
        RagSettings,
        carry_graph_files,
        index_dir,
        open_index,
        workspace_of,
    )

    settings = RagSettings(embedding_model=HASH_MODEL, embedding_dim=DIM)

    async def llm(*_args, **_kwargs):
        raise AssertionError("модель не нужна")

    before = resident_mb()
    started = time.perf_counter()
    if mode == "carry":
        report = carry_graph_files(vault, DIM)
        return {
            "seconds": time.perf_counter() - started,
            "rss_before_mb": before,
            "peak_mb": peak_mb(),
            "report": report,
        }
    if mode == "level1":
        from aec_rag.db import open_index as open_db
        from aec_rag.index_format import carry_over

        conn = open_db(vault / ".aecpilot" / "index.db")
        carried = carry_over(conn, vault, DIM)
        conn.close()
        return {
            "seconds": time.perf_counter() - started,
            "rss_before_mb": before,
            "peak_mb": peak_mb(),
            "carried": carried,
        }
    if mode == "files":
        from lightrag import LightRAG
        from lightrag.kg.shared_storage import initialize_pipeline_status

        rag = LightRAG(
            working_dir=str(index_dir(vault)),
            embedding_func=hash_embedding_func(),
            llm_model_func=llm,
            workspace=workspace_of(vault),
        )
        await rag.initialize_storages()
        await initialize_pipeline_status()
    else:
        rag = await open_index(vault, settings, embedding_func=hash_embedding_func(), llm_func=llm)
    opened_s = time.perf_counter() - started
    opened = resident_mb()
    started = time.perf_counter()
    graph = await rag.chunk_entity_relation_graph.get_knowledge_graph(probe, max_depth=2)
    hits = await rag.entities_vdb.query(probe, top_k=40)
    query_ms = (time.perf_counter() - started) * 1000
    return {
        "open_s": opened_s,
        "query_ms": query_ms,
        "nodes": len(graph.nodes),
        "hits": len(hits),
        "rss_before_mb": before,
        "rss_opened_mb": opened,
        "rss_queried_mb": resident_mb(),
    }


def fresh(vault: Path, mode: str, probe: str = "") -> dict[str, Any]:
    output = subprocess.run(
        [sys.executable, str(Path(__file__).resolve()), "_once", str(vault), mode, probe],
        capture_output=True,
        text=True,
        encoding="utf-8",
        check=True,
    )
    return json.loads(output.stdout.strip().splitlines()[-1])


def measure(vault: Path, mode: str, probe: str, repeat: int) -> dict[str, Any]:
    runs = [fresh(vault, mode, probe) for _ in range(repeat)]

    def med(key: str, digits: int = 1) -> float:
        return round(statistics.median(run[key] for run in runs), digits)

    return {
        "open_s": med("open_s", 2),
        "open_s_runs": [round(run["open_s"], 2) for run in runs],
        "query_ms": med("query_ms"),
        "memory_mb": round(
            statistics.median(run["rss_queried_mb"] - run["rss_before_mb"] for run in runs), 1
        ),
        "memory_mb_runs": [round(run["rss_queried_mb"] - run["rss_before_mb"], 1) for run in runs],
        "nodes_answered": runs[0]["nodes"],
        "entity_hits": runs[0]["hits"],
    }


def write_level1_file(vault: Path) -> int:
    """The 0.1 ``vdb_chunks.json`` of a synthetic project, from its own vectors."""
    import numpy as np
    from aec_rag.db import open_index as open_db
    from aec_rag.lightrag_bridge import chunk_key, document_id
    from aec_rag.rag_index import index_dir, workspace_of
    from nano_vectordb import NanoVectorDB

    conn = open_db(vault / ".aecpilot" / "index.db")
    folder = index_dir(vault) / workspace_of(vault)
    folder.mkdir(parents=True, exist_ok=True)
    database = NanoVectorDB(DIM, storage_file=str(folder / "vdb_chunks.json"))
    rows = []
    for source_id, rel_path, chunk_id, text_, blob in conn.execute(
        "SELECT c.source_id, c.rel_path, c.chunk_id, c.text, v.embedding FROM chunks AS c "
        "JOIN chunk_vectors AS v ON v.rowid = c.id"
    ):
        rows.append(
            {
                "__id__": chunk_key(document_id(source_id, rel_path), chunk_id),
                "content": text_,
                "__vector__": np.frombuffer(blob, dtype=np.float32),
            }
        )
    database.upsert(rows)
    database.save()
    # As if 0.1 had left it: no vectors in index.db yet, no format number.
    conn.execute("DELETE FROM chunk_vectors")
    conn.commit()
    conn.close()
    return len(rows)


def cmd_all(args) -> dict[str, Any]:
    args.workdir.mkdir(parents=True, exist_ok=True)
    (args.workdir / MARKER).touch()
    report: dict[str, Any] = {
        "task": "T95",
        "date": time.strftime("%Y-%m-%d"),
        "python": sys.version.split()[0],
        "repeat": args.repeat,
        "graph": {},
    }
    for entities in args.entities:
        vault = args.workdir / f"graph-{entities}" / "vault"
        if vault.exists():
            shutil.rmtree(vault.parent)
        print(f"graph: {entities} сущностей — файлы LightRAG", flush=True)
        built = build_legacy_graph(vault, entities, seed=95)
        files = measure(vault, "files", built["probe"], args.repeat)
        print(f"   файлы: открытие {files['open_s']} с, +{files['memory_mb']} МиБ", flush=True)
        carry = fresh(vault, "carry")
        store = vault / ".aecpilot" / "lightrag" / "lightrag.db"
        ours = measure(vault, "sqlite", built["probe"], args.repeat)
        print(f"   lightrag.db: открытие {ours['open_s']} с, +{ours['memory_mb']} МиБ", flush=True)
        report["graph"][str(entities)] = {
            "build": built,
            "files": files,
            "carry": {
                "seconds": round(carry["seconds"], 1),
                "peak_over_start_mb": round(carry["peak_mb"] - carry["rss_before_mb"], 1),
                "report": carry["report"],
            },
            "store_mb": round(store.stat().st_size / 1048576, 1),
            "sqlite": ours,
        }
    if args.level1_vault:
        source = args.level1_vault
        copy = args.workdir / "level1-move" / "vault"
        if copy.parent.exists():
            shutil.rmtree(copy.parent)
        shutil.copytree(source, copy)
        written = write_level1_file(copy)
        print(f"level1: перенос {written} векторов из файла 0.1", flush=True)
        moved = fresh(copy, "level1")
        size = (copy / ".aecpilot" / "lightrag").rglob("vdb_chunks.json")
        report["level1_move"] = {
            "chunks": written,
            "file_mb": round(next(size).stat().st_size / 1048576, 1),
            "seconds": round(moved["seconds"], 1),
            "peak_over_start_mb": round(moved["peak_mb"] - moved["rss_before_mb"], 1),
            "carried": moved["carried"],
        }
        shutil.rmtree(copy.parent)
    return report


def main(argv: list[str] | None = None) -> int:
    sys.stdout.reconfigure(encoding="utf-8")
    parser = argparse.ArgumentParser(prog="graph_bench")
    sub = parser.add_subparsers(dest="command", required=True)
    p = sub.add_parser("all")
    p.add_argument("--workdir", type=Path, default=DEFAULT_WORKDIR)
    p.add_argument("--entities", type=int, nargs="+", default=[10000, 50000])
    p.add_argument("--repeat", type=int, default=3)
    p.add_argument("--level1-vault", type=Path)
    p.add_argument("--out", type=Path)
    p = sub.add_parser("_once")
    p.add_argument("vault", type=Path)
    p.add_argument("mode", choices=["files", "sqlite", "carry", "level1"])
    p.add_argument("probe", nargs="?", default="")
    args = parser.parse_args(argv)
    if args.command == "_once":
        print(json.dumps(asyncio.run(once(args.vault, args.mode, args.probe)), ensure_ascii=False))
        return 0
    report = cmd_all(args)
    text_ = json.dumps(report, ensure_ascii=False, indent=2)
    print(text_)
    if args.out:
        args.out.write_text(text_ + "\n", encoding="utf-8")
    return 0


if __name__ == "__main__":
    os.environ.setdefault("PYTHONIOENCODING", "utf-8")
    raise SystemExit(main())
