"""Facts follow the embedding model — on the real Mem0 and the real qdrant (task T127, UR70).

Free: no network and no keys. Embeddings are a local function whose width depends on the
model's name, the LLM is never called (`infer=False`), the store is a temporary folder.

    runtime/.hermes-venv/Scripts/python.exe runtime/mem0-move-probe.py
"""

from __future__ import annotations

import hashlib
import os
import sys
import tempfile
import time
from pathlib import Path

RUNTIME = Path(__file__).resolve().parent
sys.path[:0] = [str(RUNTIME), str(RUNTIME / ".hermes-src"), str(RUNTIME.parent / "plugins")]
os.environ["MEM0_TELEMETRY"] = "False"

from probe_mem0_home import make_probe_home  # noqa: E402

make_probe_home()

WIDTH = {"cloud-a": 8, "local-b": 12, "local-c": 16}
CALLS: list[str] = []
BROKEN = {"on": False}


def vector(model: str, text: str) -> list[float]:
    digest = hashlib.sha256((model + text).encode()).digest()
    return [byte / 255 for byte in digest[: WIDTH[model]]]


def config(path: str, model: str) -> dict:
    api = {"api_key": "probe-not-a-key", "openai_base_url": "http://127.0.0.1:9/v1"}
    return {
        "vector_store": {
            "provider": "qdrant",
            "config": {
                "path": path,
                "collection_name": "mem0" if model == "cloud-a" else f"mem0-{model}",
            },
        },
        "llm": {"provider": "openai", "config": {**api, "model": "never-called"}},
        "embedder": {
            "provider": "openai",
            "config": {**api, "model": model, "embedding_dims": WIDTH[model]},
        },
    }


def main() -> int:
    from aec_secret_filter import mem0_move
    from aec_secret_filter.mem0_shared import install_mem0_backend
    from mem0.embeddings.openai import OpenAIEmbedding
    from plugins.memory import import_provider_module

    def embed_batch(self, texts, memory_action="add"):  # noqa: ARG001 — their signature
        if BROKEN["on"] and len(CALLS) > 0:
            raise ConnectionError("the embedding server went away")
        CALLS.append(self.config.model)
        return [vector(self.config.model, text) for text in texts]

    OpenAIEmbedding.embed = lambda self, text, memory_action=None: vector(self.config.model, text)
    OpenAIEmbedding.embed_batch = embed_batch

    assert install_mem0_backend()
    module = import_provider_module("mem0", "_backend")
    path = str(Path(tempfile.mkdtemp(prefix="aec-mem0-move-")) / "mem0_qdrant")
    failed = 0

    def check(name: str, ok: bool, seen: object = "") -> None:
        nonlocal failed
        failed += not ok
        print(("ok  " if ok else "FAIL"), name, "" if ok else seen)

    def settled() -> dict:
        deadline = time.time() + 60
        while time.time() < deadline:
            state = mem0_move.state_of(os.path.realpath(path)) or {}
            if not state.get("running"):
                return state
            time.sleep(0.05)
        return {"timeout": True}

    def texts(backend, project: str) -> dict:
        found = backend._memory.get_all(filters={"user_id": project}, top_k=1000)["results"]
        return {item["id"]: item["memory"] for item in found}

    def names(backend) -> set[str]:
        found = backend._memory.vector_store.client.get_collections().collections
        return {item.name for item in found}

    talk = module.OSSBackend(config(path, "cloud-a"))
    for project in ("project-1", "project-2"):
        for number in range(80):
            talk.add(
                [{"role": "user", "content": f"{project}: Плита ПК-{number} марки B25"}],
                user_id=project,
                agent_id="hermes",
                infer=False,
            )
    before = texts(talk, "project-1")
    settled()
    check("facts are written with the first model", len(before) == 80, len(before))

    # The model changes while a conversation still holds the store.
    fresh = module.OSSBackend(config(path, "local-b"))
    check("a new model opens while a conversation holds the store", True)
    state = settled()
    check("every fact is counted and moved", state.get("done") == state.get("total") == 160, state)
    check("ids and texts are the same", texts(fresh, "project-1") == before)
    check("projects stay apart", len(texts(fresh, "project-2")) == 80)
    check("the old conversation sees the same store", texts(talk, "project-1") == before)
    check("the old collection is gone", "mem0" not in names(fresh), names(fresh))
    hit = fresh.search(before[next(iter(before))], filters={"user_id": "project-1"}, top_k=1)
    check("search answers with the new vectors", bool(hit), hit)

    # Stopped half-way by a dead server, finished at the next open.
    CALLS.clear()
    BROKEN["on"] = True
    third = module.OSSBackend(config(path, "local-c"))
    state = settled()
    partly = len(texts(third, "project-1")) + len(texts(third, "project-2"))
    check("a failure stops the move and is reported", bool(state.get("error")), state)
    check("what was moved stays, the rest waits", 0 < partly < 160, partly)
    BROKEN["on"] = False
    again = module.OSSBackend(config(path, "local-c"))
    settled()
    check("the next open finishes the move", texts(again, "project-1") == before)
    check("nothing is lost or doubled", len(texts(again, "project-2")) == 80)

    # The same fact written under both models is kept once.
    back = module.OSSBackend(config(path, "cloud-a"))
    settled()
    check("the first model gets its facts back", texts(back, "project-1") == before)

    for backend in (talk, fresh, third, again, back):
        backend.close()
    check("the store is released", not module._LOCAL_QDRANT_MEMORIES, module._LOCAL_QDRANT_MEMORIES)
    print("\nall checks passed" if not failed else f"\n{failed} failed")
    return 1 if failed else 0


if __name__ == "__main__":
    code = main()
    sys.stdout.flush()
    os._exit(code)
