"""Facts follow the embedding model (task T127, UR70).

Vectors of two models cannot be compared, so the memory store keeps a collection per model
(`runtime/memory-config.mjs::memoryCollection`). Until 0.3 a new model meant an empty
collection, with the old facts out of sight until the old model came back. Now the facts are
re-embedded: whatever lies in the other models' collections is read, embedded with the model
in use and written to its collection under the same ids, then removed from the old one.

WHY HERE, IN THE CORE'S PROCESS. The built-in qdrant lets one process hold its folder.

SAFE TO STOP AT ANY POINT. A batch leaves the old collection only after it is in the new one,
and the ids are the same, so a move cut short goes on from where it stood at the next open —
no marker file. The store's own lock is held for reads and writes, not for the model's call:
a conversation never waits for the whole move.
"""

from __future__ import annotations

import logging
import threading
from collections.abc import Iterator
from typing import Any

logger = logging.getLogger(__name__)

BATCH = 64
_FIRST = "mem0"
_ENTITIES = "_entities"

_LOCK = threading.Lock()
_STATE: dict[str, dict] = {}


def state_of(path: str | None) -> dict | None:
    """Progress of the move in this store: `{done, total, running, error}`; None — never moved."""
    with _LOCK:
        state = _STATE.get(path or "")
        return dict(state) if state else None


def _is_facts(name: str) -> bool:
    return (name == _FIRST or name.startswith(_FIRST + "-")) and not name.endswith(_ENTITIES)


def _names(client: Any) -> list[str]:
    return sorted(item.name for item in client.get_collections().collections)


def _batches(client: Any, name: str) -> Iterator[list]:
    """Records page by page; those without a text are not facts and stay where they are."""
    offset = None
    while True:
        records, following = client.scroll(
            name, limit=BATCH, offset=offset, with_payload=True, with_vectors=False
        )
        yield [record for record in records if (record.payload or {}).get("data")]
        if following is None:
            return
        offset = following


def pending(memory: Any) -> int:
    """How many facts wait in the collections of other models."""
    store = memory.vector_store
    names = _names(store.client)
    return sum(
        len(batch)
        for name in names
        if _is_facts(name) and name != store.collection_name
        for batch in _batches(store.client, name)
    )


def _seen(payload: dict) -> tuple:
    return payload.get("user_id"), payload.get("agent_id"), payload.get("hash")


def _move_collection(source: str, store: Any, backend: Any, memory: Any, on_moved: Any) -> None:
    """`source` into `store` (a mem0 vector store of the model in use). Returns quietly when
    the backend has switched to yet another model meanwhile."""
    client = store.client
    with backend._lock:
        # The same fact written under both models is kept once.
        have = {
            _seen(record.payload)
            for batch in _batches(client, store.collection_name)
            for record in batch
            if record.payload.get("hash")
        }
        pages = [[record.id for record in batch] for batch in _batches(client, source)]
    for ids in pages:
        if not ids:
            continue
        with backend._lock:
            if backend._memory is not memory:
                return
            records = client.retrieve(source, ids=ids, with_payload=True)
        fresh = [record for record in records if _seen(record.payload) not in have]
        vectors = (
            memory.embedding_model.embed_batch([record.payload["data"] for record in fresh], "add")
            if fresh
            else []
        )
        with backend._lock:
            if backend._memory is not memory:
                return
            if fresh:
                store.insert(
                    vectors=vectors,
                    payloads=[record.payload for record in fresh],
                    ids=[record.id for record in fresh],
                )
            client.delete(source, points_selector=ids)
        on_moved(len(ids))
    with backend._lock:
        if backend._memory is memory and client.count(source).count == 0:
            client.delete_collection(source)


def move(backend: Any, state: dict) -> None:
    """Everything from the other models' collections into the one in use: the facts first,
    then the index of names mem0 keeps beside them."""
    memory = backend._memory
    store = memory.vector_store

    def moved(count: int) -> None:
        with _LOCK:
            state["done"] += count

    with backend._lock:
        names = _names(store.client)
    sources = [name for name in names if _is_facts(name) and name != store.collection_name]
    for name in sources:
        _move_collection(name, store, backend, memory, moved)
    for name in sources:
        if name + _ENTITIES in names and backend._memory is memory:
            with backend._lock:
                target = memory.entity_store
            _move_collection(name + _ENTITIES, target, backend, memory, lambda _count: None)


def start(path: str, open_lease: Any) -> threading.Thread | None:
    """One move per store at a time. `open_lease()` gives a backend of the mover's own, so the
    store stays open under it when the conversation that started the move is over."""
    with _LOCK:
        if (_STATE.get(path) or {}).get("running"):
            return None
        state = {"done": 0, "total": 0, "running": True, "error": None}
        _STATE[path] = state
    lease = None
    try:
        lease = open_lease()
        with lease._lock:
            state["total"] = pending(lease._memory)
    except Exception as error:
        with _LOCK:
            state.update(running=False, error=type(error).__name__)
        logger.warning("aec-secret-filter: facts were not counted (%s)", type(error).__name__)
        if lease is not None:
            lease.close()
        return None

    def work() -> None:
        try:
            while True:
                memory = lease._memory
                move(lease, state)
                if lease._memory is memory:
                    break
                # Another model was chosen on the way: count again and go on with that one.
                with lease._lock:
                    left = pending(lease._memory)
                with _LOCK:
                    state.update(done=0, total=left)
            if state["total"]:
                logger.info("aec-secret-filter: %d facts re-embedded", state["done"])
        except Exception as error:
            # The text may quote the provider's answer; the type is enough for the log.
            with _LOCK:
                state["error"] = type(error).__name__
            logger.warning(
                "aec-secret-filter: re-embedding stopped at %d of %d (%s), "
                "goes on at the next open",
                state["done"],
                state["total"],
                type(error).__name__,
            )
        finally:
            with _LOCK:
                state["running"] = False
            lease.close()

    thread = threading.Thread(target=work, name="aec-mem0-move", daemon=True)
    thread.start()
    return thread
