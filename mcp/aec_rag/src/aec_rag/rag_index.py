"""Per-project LightRAG index living under ``<vault>/.aecpilot/`` (task 2.8).

Storage is embedded and file-based, per SPECIFICATION C4 («без серверов»): the
index is a directory next to `index.db`, and deleting the vault deletes the
index with it.

The one thing this module guards on its own is the embedding model. Vectors
built by one model mean nothing to another — a switched model does not degrade
the answers, it invalidates the whole index — so the model that built the index
is written down next to it and checked on every open (SPECIFICATION C5).
"""

from __future__ import annotations

import asyncio
import hashlib
import json
import os
from dataclasses import dataclass, replace
from datetime import UTC, datetime
from pathlib import Path
from typing import TYPE_CHECKING, Any

from aec_rag.project_config import ProjectConfigError

if TYPE_CHECKING:
    from lightrag import LightRAG

# The provider is the person's choice, not ours (D-154, SPECIFICATION C5). The
# desktop app resolves it from the agent's own `model.provider` and passes, in
# this server's environment: the OpenAI-compatible address, the NAME of the
# variable holding the key, the embedding model (used when the project does not
# name one) and the extraction model. Nothing here falls back to a provider.
BASE_URL_ENV = "AEC_RAG_BASE_URL"
KEY_ENV_NAME_ENV = "AEC_RAG_KEY_ENV"
EMBEDDING_MODEL_ENV = "AEC_RAG_EMBEDDING_MODEL"
# LightRAG calls an LLM per chunk to pull out entities and relations, so this is
# the model that decides what an ingest costs.
EXTRACTION_MODEL_ENV = "AEC_RAG_EXTRACTION_MODEL"
# Task T80 (UR53, decision 0021): the extraction model may come from ANOTHER
# provider than the embeddings. When these two are set they apply to the
# extraction calls; when not, extraction uses the shared address and key above.
EXTRACTION_BASE_URL_ENV = "AEC_RAG_EXTRACTION_BASE_URL"
EXTRACTION_KEY_ENV_NAME_ENV = "AEC_RAG_EXTRACTION_KEY_ENV"
# A local OpenAI-compatible server (Ollama, LM Studio) has no key. The app then
# passes an address and an EMPTY key-variable name; the OpenAI client refuses an
# empty key, the local server ignores whatever it gets — so it gets this.
NO_KEY_PLACEHOLDER = "no-key"
# Why there is no provider, in words, when the app could not resolve one (task
# 3G.49, D-172): an agent on a subscription has no key this server could use. The
# refusal carries the reason and where to choose, instead of «not set».
UNAVAILABLE_ENV = "AEC_RAG_UNAVAILABLE"


def _no_provider(detail: str) -> RagIndexError:
    """The refusal for a missing provider: the app's reason when it gave one."""
    reason = os.environ.get(UNAVAILABLE_ENV, "").strip()
    return RagIndexError(reason or detail)


# The language entity names are written in (finding D-38).
#
# MEASURED 2026-08-24, and it corrects the finding's own diagnosis. Russian
# documents were producing half-translated, half-transliterated names —
# `Severnaya Site`, `Shumozashchitny Screen`, `Pritychnaya Ustanovka P-1`,
# `Exhaust Unit V-1` beside `Vytyazhnaya Ustanovka V-1` — so one entity landed
# in the graph twice, under two languages, and a duplicate does not merely take
# up room: it splits one entity's relations across two nodes.
#
# The cause is not the model being wilful and not task 5.14 (the agent's reply
# language), which is where the finding sent it. It is a default we never set:
# LightRAG's extraction prompt carries "The entire output (entity names,
# keywords, and descriptions) must be written in `{language}`", the value comes
# from `addon_params["language"]`, and its default is
# `DEFAULT_SUMMARY_LANGUAGE = "English"` (lightrag/constants.py). We passed no
# `addon_params` at all, so the model was being told, on every Russian
# document, to write the output in English — and it obliged, translating some
# names and transliterating others.
#
# Any single value removes the split; Russian is the one this product's readers
# actually read, and it lets their own rule "proper nouns keep their original
# language" work in our favour instead of against it.
EXTRACTION_LANGUAGE = "Russian"

# Task 3L.7, owner decision 2026-10-12: entity types of a structural-design
# (КР) project instead of LightRAG's general ones — `Person`, `Creature`,
# `Event` and the like name nothing in a set of drawings and calculations, and
# the graph filled up with `Other`. LightRAG 1.5.6 takes the types as ONE
# STRING, `addon_params["entity_types_guidance"]`, injected into the extraction
# prompt as is; the older list form (`ENTITY_TYPES`) now stops LightRAG at
# start. Each type is one word: LightRAG drops spaces and lowercases the type
# the model returns.
#
# This edits the extraction prompt. By the owner's decision there is no eval
# for it (waiver, AGENTS.md §9); the check is a live build on a КР sample. The
# changed prompt also misses LightRAG's extraction cache, so a graph built with
# the old types keeps them until «Перестроить граф» (`graph-add --rebuild`).
ENTITY_TYPES_GUIDANCE = "\n".join(
    (
        "Отнеси каждую сущность к одному из типов ниже. Если ни один не подходит — `Прочее`.",
        "",
        "- Документ: проектный документ, раздел, том, чертёж, лист, ведомость "
        "(шифр «…-КР», «…-АР», «…-ИГИ»)",
        "- Норматив: нормативный документ или его пункт (СП 63.13330, ГОСТ 27751, СНиП, п. 8.3.12)",
        "- Конструкция: элемент здания или сооружения (фундамент, свая, ростверк, плита, "
        "колонна, балка, стена, перекрытие, лестница)",
        "- Узел: соединение или сопряжение элементов (узел опирания, стык, анкеровка, "
        "закладная деталь)",
        "- Материал: материал и его класс или марка (бетон B25 F150 W6, арматура А500С, "
        "сталь С255)",
        "- Нагрузка: нагрузка или воздействие (постоянная, снеговая, ветровая, полезная, "
        "сейсмическая)",
        "- Параметр: величина с единицей измерения (толщина, пролёт, отметка, защитный слой, "
        "прогиб, несущая способность)",
        "- Расчёт: расчёт, проверка или их результат (по прочности, по прогибу, "
        "на продавливание, по трещиностойкости)",
        "- Грунт: инженерно-геологический элемент, грунт, грунтовые воды (ИГЭ-2, суглинок, УГВ)",
        "- Место: часть здания или участка (этаж, секция, ось, отметка, помещение, участок)",
        "- Организация: заказчик, проектировщик, экспертиза, изыскатель, подрядчик",
        "- Работа: работа или требование к её производству (бетонирование, гидроизоляция, "
        "обследование, испытание)",
    )
)

# How patiently an embedding call waits out a rate limit. Seven attempts
# starting at 5 s and doubling to 120 s spans about eight minutes — long
# enough for a per-minute quota to refill several times over.
RATE_LIMIT_ATTEMPTS = 7
RATE_LIMIT_FIRST_WAIT_SECONDS = 5
RATE_LIMIT_MAX_WAIT_SECONDS = 120

_FINGERPRINT_NAME = "aec-index.json"


class RagIndexError(Exception):
    """Raised when the index cannot be opened as configured."""


@dataclass(frozen=True)
class RagSettings:
    embedding_model: str
    # `None` until known: taken from the index fingerprint when the same model
    # built it, otherwise measured with one call when the index is opened. The
    # vector store is created with this number, so it is never guessed.
    embedding_dim: int | None = None
    extraction_model: str = ""
    extraction_language: str = EXTRACTION_LANGUAGE


def index_dir(vault: Path | str) -> Path:
    return Path(vault) / ".aecpilot" / "lightrag"


def workspace_of(vault: Path | str) -> str:
    """LightRAG's isolation key for this vault.

    It is not decoration. LightRAG keeps its shared storage — pipeline status,
    the KV stores, the document register — in **process-global** maps keyed by
    ``(workspace, namespace)``, so two indexes opened in one process with the
    default empty workspace share one document register. Measured 2026-08-15:
    a file called `задание.pdf` in one project then makes `задание.pdf` in the
    next look like a duplicate, and it is silently not indexed.
    """
    digest = hashlib.sha256(str(Path(vault).resolve()).encode()).hexdigest()
    return f"aec-{digest[:16]}"


def load_settings(project_path: Path | str) -> RagSettings:
    """Read the RAG settings out of a vault's ``project.json`` and the provider env.

    An empty or missing ``settings.embedding_model`` means "not chosen for this
    project" and resolves to the provider's embedding model. With neither there
    is nothing to build an index with, and that is said, not guessed.
    """
    path = Path(project_path)
    if path.is_dir():
        path = path / ".aecpilot" / "project.json"
    if not path.is_file():
        raise ProjectConfigError(f"project.json not found: {path}")

    try:
        data = json.loads(path.read_text(encoding="utf-8"))
    except json.JSONDecodeError as exc:
        raise ProjectConfigError(f"project.json is not valid JSON: {path} ({exc})") from exc

    settings = data.get("settings") if isinstance(data, dict) else None
    configured = (settings or {}).get("embedding_model") or ""
    model = configured.strip() or os.environ.get(EMBEDDING_MODEL_ENV, "").strip()
    if not model:
        raise _no_provider(
            "модель эмбеддингов не выбрана: провайдер не задан — выберите его в окне "
            "«Индекс и память» (палитра команд, Ctrl+K)"
        )

    language = ((settings or {}).get("extraction_language") or "").strip() or EXTRACTION_LANGUAGE

    fingerprint = read_fingerprint(path.parent.parent) or {}
    known_dim = fingerprint.get("embedding_dim")
    same_model = fingerprint.get("embedding_model") == model and isinstance(known_dim, int)

    return RagSettings(
        embedding_model=model,
        embedding_dim=known_dim if same_model else None,
        extraction_model=os.environ.get(EXTRACTION_MODEL_ENV, "").strip(),
        extraction_language=language,
    )


def read_fingerprint(vault: Path | str) -> dict[str, Any] | None:
    """What the existing index was built with, or ``None`` if there is none."""
    path = index_dir(vault) / _FINGERPRINT_NAME
    if not path.is_file():
        return None
    try:
        return json.loads(path.read_text(encoding="utf-8"))
    except json.JSONDecodeError:
        return None


def check_compatible(vault: Path | str, settings: RagSettings) -> None:
    """Refuse to open an index built by a different embedding model.

    The message says what to do, not just what is wrong: a mismatch is only
    fixable by re-indexing everything, and silently answering from vectors of
    another model would look like the product working badly rather than like a
    setting that changed.
    """
    fingerprint = read_fingerprint(vault)
    if fingerprint is None:
        return
    built_with = fingerprint.get("embedding_model")
    if built_with and built_with != settings.embedding_model:
        raise RagIndexError(
            f"индекс построен моделью {built_with!r}, а в настройках {settings.embedding_model!r}: "
            "векторы разных моделей несравнимы, нужен полный повторный ingest"
        )

    # Язык извлечения проверяется по той же причине и с тем же исходом
    # (находка D-38). Дописать в граф, построенный на другом языке, значит
    # завести ВТОРОЕ имя каждой сущности — ровно тот дубль, ради устранения
    # которого язык и задаётся. Молча смешать хуже, чем отказать: расщепление
    # связей по двум узлам человек в ответе не увидит.
    #
    # У индексов, построенных до появления этого поля, его в отпечатке нет.
    # Отсутствие — не расхождение: они собраны английским умолчанием LightRAG,
    # и объявить их несовместимыми задним числом значило бы потребовать
    # повторного ingest у того, кто ничего не менял.
    language_built_with = fingerprint.get("extraction_language")
    if language_built_with and language_built_with != settings.extraction_language:
        raise RagIndexError(
            f"индекс построен с языком извлечения {language_built_with!r}, "
            f"а в настройках {settings.extraction_language!r}: одна сущность получит "
            "два имени на двух языках, нужен полный повторный ingest"
        )


def drop_index(vault: Path | str) -> None:
    """Remove the built index so another embedding model can build it anew (task 3G.7).

    Only derived state goes: the LightRAG directory and the graph's *facts* in
    ``index.db`` («which documents are in the graph» — it dies with the index,
    see ``graph_scope``). The person's *choice* of what the graph should cover
    stays in ``project.json``, so the graph is offered again, priced, after the
    rebuild. Called only on the person's explicit consent.
    """
    import shutil

    from aec_rag.db import open_index as open_db
    from aec_rag.index_format import mark_current
    from aec_rag.lightrag_storage import STORE_FILE, clear
    from aec_rag.vectors import drop_vectors

    directory = index_dir(vault)
    if directory.exists():
        # The storages' file is emptied, not deleted: a running server may
        # hold it open, and Windows refuses to delete an open file (T94).
        clear(directory)
        kept = {STORE_FILE, f"{STORE_FILE}-wal", f"{STORE_FILE}-shm"}
        for child in directory.iterdir():
            if child.name in kept:
                continue
            if child.is_dir():
                shutil.rmtree(child)
            else:
                child.unlink()
    index_db = Path(vault) / ".aecpilot" / "index.db"
    if index_db.is_file():
        conn = open_db(index_db)
        try:
            with conn:
                conn.execute("DELETE FROM graph_documents")
            # Task T93: the level-1 vectors are the other model's too.
            drop_vectors(conn)
        finally:
            conn.close()
    # Nothing of the previous format is left to carry over: the full ingest
    # that follows writes the current one.
    mark_current(Path(vault) / ".aecpilot" / "project.json")


def write_fingerprint(vault: Path | str, settings: RagSettings) -> None:
    directory = index_dir(vault)
    directory.mkdir(parents=True, exist_ok=True)
    (directory / _FINGERPRINT_NAME).write_text(
        json.dumps(
            {
                "embedding_model": settings.embedding_model,
                "embedding_dim": settings.embedding_dim,
                "extraction_model": settings.extraction_model,
                "extraction_language": settings.extraction_language,
                "created_at": datetime.now(UTC).isoformat(),
            },
            ensure_ascii=False,
            indent=2,
        ),
        encoding="utf-8",
    )


def _role_env(role: str, shared: str, extraction: str) -> str:
    """The variable for ``role``: extraction's own when the app set it."""
    if role == "extraction" and os.environ.get(extraction, "").strip():
        return extraction
    return shared


def base_url(role: str = "embedding") -> str:
    """The provider's OpenAI-compatible address for ``role`` (``embedding`` or
    ``extraction``; see ``BASE_URL_ENV`` and ``EXTRACTION_BASE_URL_ENV``)."""
    url = os.environ.get(_role_env(role, BASE_URL_ENV, EXTRACTION_BASE_URL_ENV), "").strip()
    if not url:
        raise _no_provider("провайдер индекса не задан: не указан адрес")
    return url


def api_key(role: str = "embedding") -> str:
    """The provider key for ``role``, from the process environment and nowhere else.

    The desktop app keeps it in safeStorage and injects it when it spawns this
    server (PLAN rule R2); it is never read from a file here and never written
    to one. Which variable holds it is the provider's, passed by name. No name
    with an address set is a local server without a key (T80): the placeholder.
    """
    name_env = _role_env(role, KEY_ENV_NAME_ENV, EXTRACTION_KEY_ENV_NAME_ENV)
    if role == "extraction" and name_env == KEY_ENV_NAME_ENV:
        # Extraction's own address without its own key variable: a keyless
        # local server, not the embeddings' key sent to another provider.
        if os.environ.get(EXTRACTION_BASE_URL_ENV, "").strip():
            return NO_KEY_PLACEHOLDER
    name = os.environ.get(name_env, "").strip()
    if not name:
        base_url(role)  # no address either — the refusal says «не задан»
        return NO_KEY_PLACEHOLDER
    key = os.environ.get(name, "").strip()
    if not key:
        raise RagIndexError(f"переменная окружения {name} не задана")
    return key


async def measure_embedding_dim(model: str) -> int:
    """One embedding call, no width requested: the model's own width.

    Done only when a model builds an index for the first time; the number then
    lives in the fingerprint and is read from there.
    """
    from lightrag.llm.openai import openai_embed

    vectors = await openai_embed.func(
        ["проба ширины вектора"],
        model=model,
        api_key=api_key("embedding"),
        base_url=base_url("embedding"),
    )
    return int(len(vectors[0]))


def _default_embedding_func(settings: RagSettings):
    from lightrag.llm.openai import openai_embed
    from lightrag.utils import EmbeddingFunc

    async def embed_once(texts: list[str], **kwargs: Any):
        # ``.func``, not ``openai_embed`` itself, and ``embedding_dim`` passed
        # explicitly. Their `openai_embed` is decorated into an `EmbeddingFunc`
        # that declares the width of `text-embedding-3-small` and validates
        # every answer against **that** number, whatever model was asked for:
        # calling it from inside another `EmbeddingFunc` is the double
        # decoration their own docstring calls out, and with our 3072-wide
        # model it dies with «expected 10 vectors but got 20» (measured
        # 2026-08-15, task 2.9a). `.func` is the unwrapped implementation —
        # retries included, since `@retry` sits under the wrapper — and
        # `embedding_dim` makes the API return exactly the width the index
        # fingerprint claims.
        return await openai_embed.func(
            texts,
            model=settings.embedding_model,
            api_key=api_key("embedding"),
            base_url=base_url("embedding"),
            embedding_dim=settings.embedding_dim,
        )

    async def embed(texts: list[str], **kwargs: Any):
        """The same call, but patient with a rate limit.

        Their binding retries three times over about a minute. Measured
        2026-08-15 indexing a real ТЗ: that is not enough on an ordinary account
        — the retries ran out, LightRAG halted the pipeline, and the whole
        document was lost, not just the batch. Indexing is a background job, so
        waiting minutes is free; failing is not.
        """
        from openai import RateLimitError

        delay = RATE_LIMIT_FIRST_WAIT_SECONDS
        for attempt in range(RATE_LIMIT_ATTEMPTS):
            try:
                return await embed_once(texts, **kwargs)
            except RateLimitError:
                if attempt == RATE_LIMIT_ATTEMPTS - 1:
                    raise
                await asyncio.sleep(delay)
                delay = min(delay * 2, RATE_LIMIT_MAX_WAIT_SECONDS)
        raise RagIndexError("недостижимо")  # pragma: no cover

    return EmbeddingFunc(
        embedding_dim=settings.embedding_dim,
        max_token_size=8192,
        model_name=settings.embedding_model,
        func=embed,
    )


def _default_llm_func(settings: RagSettings):
    from lightrag.llm.openai import openai_complete_if_cache

    async def complete(prompt: str, system_prompt: str | None = None, **kwargs: Any) -> str:
        kwargs.pop("hashing_kv", None)
        if not settings.extraction_model:
            raise _no_provider("модель разбора не выбрана: провайдер не задан")
        return await openai_complete_if_cache(
            settings.extraction_model,
            prompt,
            system_prompt=system_prompt,
            api_key=api_key("extraction"),
            base_url=base_url("extraction"),
            **kwargs,
        )

    return complete


async def open_embedder(
    vault: Path | str,
    settings: RagSettings,
    *,
    embedding_func: Any | None = None,
):
    """The embedding function of the vault's index, without opening LightRAG (T93).

    Level 1 — ingest and search — needs nothing else: its vectors live in
    ``index.db``. The guards are the ones :func:`open_index` applies: the model
    must be the one that built the index, and its width is known, never guessed.
    """
    check_compatible(vault, settings)
    if settings.embedding_dim is None:
        dim = (
            embedding_func.embedding_dim
            if embedding_func is not None
            else await measure_embedding_dim(settings.embedding_model)
        )
        settings = replace(settings, embedding_dim=dim)
    write_fingerprint(vault, settings)
    return embedding_func or _default_embedding_func(settings)


def graph_lightrag_ids(vault: Path | str) -> set[str]:
    """LightRAG ids of the documents ``index.db`` lists as in the graph."""
    from aec_rag.db import open_index as open_db
    from aec_rag.lightrag_bridge import document_id

    index_db = Path(vault) / ".aecpilot" / "index.db"
    if not index_db.is_file():
        return set()
    conn = open_db(index_db)
    try:
        return {
            document_id(source_id, rel_path)
            for source_id, rel_path in conn.execute(
                "SELECT source_id, rel_path FROM graph_documents"
            )
        }
    finally:
        conn.close()


def carry_graph_files(vault: Path | str, dim: int) -> dict[str, Any]:
    """Carry a graph kept in LightRAG's files into ``lightrag.db`` (T94); a
    no-op once done. No model call: vectors are copied, not computed."""
    from aec_rag.lightrag_storage import import_files

    return import_files(index_dir(vault), workspace_of(vault), dim, graph_lightrag_ids(vault))


async def open_index(
    vault: Path | str,
    settings: RagSettings,
    *,
    embedding_func: Any | None = None,
    llm_func: Any | None = None,
) -> LightRAG:
    """Open (creating on first use) the vault's index.

    ``embedding_func``/``llm_func`` are injectable so tests can exercise the
    storage layout without calling a paid API — the layout is what this task is
    about, not the model.
    """
    from lightrag import LightRAG
    from lightrag.kg.shared_storage import initialize_pipeline_status

    from aec_rag.lightrag_bridge import ChunkRegistry

    check_compatible(vault, settings)

    if settings.embedding_dim is None:
        dim = (
            embedding_func.embedding_dim
            if embedding_func is not None
            else await measure_embedding_dim(settings.embedding_model)
        )
        settings = replace(settings, embedding_dim=dim)

    directory = index_dir(vault)
    directory.mkdir(parents=True, exist_ok=True)

    # Task T94 (decision 0026): LightRAG's storages are ours, on SQLite, and
    # nothing is read at open. A graph built with LightRAG's file storages is
    # carried over once, before LightRAG sees the folder — whichever path opens
    # the graph first (a search, «add to graph», removal of a document).
    from aec_rag.lightrag_storage import LegacyMoveError, register

    storages = register()
    try:
        carry_graph_files(vault, int(settings.embedding_dim))
    except LegacyMoveError as exc:
        # The graph's operations refuse, saying why; level 1 is not opened
        # here and keeps working. Opening anyway would build a second graph
        # beside the one still in the files.
        raise RagIndexError(str(exc)) from exc

    # The chunker is ours from the first moment the instance exists (task
    # 2.10a): LightRAG's own chunker would re-cut our chunks by token count and
    # take the locator with it.
    registry = ChunkRegistry()
    rag = LightRAG(
        working_dir=str(directory),
        embedding_func=embedding_func or _default_embedding_func(settings),
        llm_model_func=llm_func or _default_llm_func(settings),
        llm_model_name=settings.extraction_model,
        chunking_func=registry.chunk,
        workspace=workspace_of(vault),
        **storages,
        # Eight concurrent embedding workers is LightRAG's default and it is
        # tuned for a generous account. Measured 2026-08-15 indexing a real ТЗ:
        # the burst tripped the provider's rate limit, the retries ran out, and
        # LightRAG halted the pipeline for the whole document. Indexing is a
        # background job — a person is not sitting in front of it — so trading
        # throughput for finishing at all is the right way round.
        embedding_func_max_async=2,
        embedding_batch_num=8,
        # Owner decision 2026-08-17, task 4D-22. Their default is 1: after the
        # first extraction pass, a second call asks "what else is left", and it
        # carries the entire first answer back into the context. Measured on the
        # mini corpus (eval/reports/gleaning.md): the second pass costs exactly
        # double — 30 LLM calls against 15, 262 674 prompt characters against
        # 127 344 — and returns 47 % more entities. But a good share of that 47 %
        # is the SAME entities under different names: `VRU-1` and
        # `Input-Distribution Device VRU-1`, `Installed Capacity` and
        # `Installed Power`, `Northen Boundary` and `Northern Boundary` (the
        # second is a typo). Duplicates are not merely surplus in a graph: they
        # split one entity's relations across two nodes. Half the price for a
        # graph that is also less fragmented. Re-check with the full eval (task
        # 6.6) — the phase-2 baseline was taken with gleaning on.
        entity_extract_max_gleaning=0,
        # Находка D-38. Без этого LightRAG велит модели писать имена сущностей
        # по-английски (`DEFAULT_SUMMARY_LANGUAGE`), и на русских документах
        # одна сущность попадала в граф дважды: переводом и транслитерацией.
        # Подробности и замер — у константы `EXTRACTION_LANGUAGE`.
        addon_params={
            "language": settings.extraction_language,
            "entity_types_guidance": ENTITY_TYPES_GUIDANCE,
        },
    )
    rag.aec_chunk_registry = registry
    await rag.initialize_storages()
    await initialize_pipeline_status()

    write_fingerprint(vault, settings)
    return rag
