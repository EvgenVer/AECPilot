"""Одинаковые и почти одинаковые документы проекта (задача T97, SPEC UR66).

Сравниваются тексты, которые уже лежат в индексе (`chunks`), а не файлы на
диске: Word и его PDF-копия, редакция под другим именем, скан с распознанным
текстом — одинаковы по смыслу, а байты у них разные. Программа только
показывает список; ничего не удаляет и не исключает из индекса (решение
владельца 2026-11-26).

Как сравнивается. Текст документа — множество «черепиц»: подряд идущих пяти
слов. Две редакции одного документа делят большую часть черепиц, чужие
документы — почти никаких. Мера — доля общих черепиц (коэффициент Жаккара).
Хранить все черепицы всех документов дорого (сотни тысяч чисел на документ),
поэтому каждый документ сжимается в подпись MinHash из 128 чисел: доля
совпавших чисел двух подписей оценивает ту же долю с ошибкой около 4 %. Пары
для сравнения отбирает LSH — подпись режется на полосы, и сравниваются только
документы, у которых совпала хоть одна полоса. Так проект в тысячи документов
не сравнивается каждый с каждым.

Память не растёт с размером документов: фрагменты читаются по одному файлу,
от файла остаются подпись и отпечаток текста.
"""

from __future__ import annotations

import hashlib
import re
import sqlite3
from collections import defaultdict
from dataclasses import dataclass

import numpy as np

#: Слов в черепице. Пять — обычный выбор для поиска заимствований: короче —
#: общие обороты («в соответствии с требованиями») сводят чужие документы,
#: длиннее — одна правка слова рвёт слишком много черепиц.
SHINGLE = 5
#: Чисел в подписи: ошибка оценки около 1/sqrt(128) ≈ 9 % в худшем случае,
#: около 4 % у порога.
PERMUTATIONS = 128
#: Полос LSH × чисел в полосе = PERMUTATIONS. 32 × 4 отбирают пары от
#: сходства около 0,4 — с запасом под порог ниже.
BANDS = 32
#: С какой доли общих черепиц документы — «почти одинаковые». Редакция с
#: переписанным разделом из десяти остаётся выше; два разных документа по
#: одному шаблону (два акта, две записки) — ниже.
NEAR = 0.6
#: Документ короче этого не сравнивается: пустые титульные листы и подписи
#: одинаковы у всех, и список из них ничего человеку не скажет.
MIN_WORDS = 30

_WORD = re.compile(r"\w+")
#: Нечётный множитель многочлена черепицы (из хеша FNV-1a, 64 бита).
_MULTIPLIER = np.uint64(0x100000001B3)
#: 128 корзин — старшие 7 бит хеша черепицы.
_BIN_BITS = 7
#: Перемешивание хеша черепицы перед раскладкой по корзинам (из splitmix64).
_MIX = np.uint64(0x9E3779B97F4A7C15)
_EMPTY = np.uint64((1 << 64) - 1)
#: Сдвиг значения, взятого у соседней корзины, на каждый шаг расстояния: больше
#: любого собственного значения корзины (57 бит).
_OFFSET = np.uint64(1 << (64 - _BIN_BITS))


@dataclass(frozen=True)
class _Doc:
    source_id: str
    rel_path: str
    digest: str
    signature: np.ndarray


def _words(text: str) -> list[str]:
    return _WORD.findall(text.casefold())


def _shingle_hashes(words: list[str]) -> np.ndarray:
    """32-битный хеш каждой черепицы, без цикла Python по черепицам.

    Слово хешируется один раз, черепица — многочлен от хешей своих слов по
    модулю 2**64 (переполнение uint64 и есть этот модуль); старшие 32 бита
    перемешаны лучше младших. Документ короче черепицы — одна черепица из всех
    его слов."""
    with np.errstate(over="ignore"):
        ids = np.fromiter(map(hash, words), dtype=np.int64, count=len(words)).view(np.uint64)
        width = min(SHINGLE, len(ids))
        count = len(ids) - width + 1
        combined = np.zeros(count, dtype=np.uint64)
        for k in range(width):
            combined = combined * _MULTIPLIER + ids[k : k + count]
    return combined >> np.uint64(32)


def _signature(words: list[str]) -> np.ndarray:
    """MinHash одной перестановкой (one permutation hashing).

    Вместо 128 хешей на черепицу — один: его старшие 7 бит выбирают одну из 128
    корзин, остальные биты — значение, и в корзине остаётся минимум. Доля
    совпавших корзин двух документов оценивает ту же долю общих черепиц, а
    работа — один проход по черепицам, а не 128. Пустая корзина (короткий
    документ) берёт значение ближайшей непустой справа со сдвигом на расстояние
    до неё — так у двух одинаковых документов пустоты заполняются одинаково
    («densification», Shrivastava 2017)."""
    with np.errstate(over="ignore"):
        hashes = _shingle_hashes(words) * _MIX
        hashes ^= hashes >> np.uint64(29)
    bins = (hashes >> np.uint64(64 - _BIN_BITS)).astype(np.intp)
    values = hashes & np.uint64((1 << (64 - _BIN_BITS)) - 1)
    signature = np.full(PERMUTATIONS, _EMPTY, dtype=np.uint64)
    np.minimum.at(signature, bins, values)
    filled = np.flatnonzero(signature != _EMPTY)
    if 0 < len(filled) < PERMUTATIONS:
        for index in np.flatnonzero(signature == _EMPTY):
            right = filled[np.searchsorted(filled, index) % len(filled)]
            distance = (right - index) % PERMUTATIONS
            signature[index] = signature[right] + np.uint64(distance) * _OFFSET
    return signature


def _documents(conn: sqlite3.Connection) -> list[_Doc]:
    """Подпись каждого файла индекса, по одному файлу за раз."""
    docs: list[_Doc] = []
    rows = conn.execute(
        "SELECT source_id, rel_path, text FROM chunks ORDER BY source_id, rel_path, ordinal"
    )
    key: tuple[str, str] | None = None
    words: list[str] = []

    def close() -> None:
        if key is None or len(words) < MIN_WORDS:
            return
        digest = hashlib.sha256(" ".join(words).encode("utf-8")).hexdigest()
        docs.append(_Doc(key[0], key[1], digest, _signature(words)))

    for source_id, rel_path, text in rows:
        if (source_id, rel_path) != key:
            close()
            key, words = (source_id, rel_path), []
        words.extend(_words(text))
    close()
    return docs


def _similarity(left: _Doc, right: _Doc) -> float:
    if left.digest == right.digest:
        return 1.0
    return float(np.mean(left.signature == right.signature))


def _candidates(docs: list[_Doc]) -> set[tuple[int, int]]:
    rows = PERMUTATIONS // BANDS
    pairs: set[tuple[int, int]] = set()
    by_digest: dict[str, list[int]] = defaultdict(list)
    for index, doc in enumerate(docs):
        by_digest[doc.digest].append(index)
    buckets: list[list[int]] = list(by_digest.values())
    for band in range(BANDS):
        table: dict[bytes, list[int]] = defaultdict(list)
        for index, doc in enumerate(docs):
            table[doc.signature[band * rows : (band + 1) * rows].tobytes()].append(index)
        buckets.extend(table.values())
    for bucket in buckets:
        for i, left in enumerate(bucket):
            for right in bucket[i + 1 :]:
                pairs.add((left, right))
    return pairs


def find_duplicates(conn: sqlite3.Connection) -> dict:
    """Группы одинаковых и почти одинаковых документов индекса.

    Группа — связная компонента пар со сходством от `NEAR`: если A похож на B,
    а B на C, все трое в одной группе (так и выглядят три редакции подряд).
    Первым в группе стоит файл с наименьшим путём; у остальных — сходство с ним.
    """
    docs = _documents(conn)
    parent = list(range(len(docs)))

    def root(i: int) -> int:
        while parent[i] != i:
            parent[i] = parent[parent[i]]
            i = parent[i]
        return i

    for left, right in _candidates(docs):
        if _similarity(docs[left], docs[right]) >= NEAR:
            parent[root(left)] = root(right)

    members: dict[int, list[int]] = defaultdict(list)
    for index in range(len(docs)):
        members[root(index)].append(index)

    groups = []
    for indices in members.values():
        if len(indices) < 2:
            continue
        indices.sort(key=lambda i: (docs[i].rel_path.casefold(), docs[i].source_id))
        first = docs[indices[0]]
        files = [
            {
                "source_id": docs[i].source_id,
                "rel_path": docs[i].rel_path,
                "similarity": round(_similarity(first, docs[i]), 3),
            }
            for i in indices
        ]
        same = all(docs[i].digest == first.digest for i in indices)
        groups.append({"kind": "same" if same else "similar", "files": files})
    groups.sort(key=lambda group: (group["kind"] != "same", group["files"][0]["rel_path"]))
    return {"files_checked": len(docs), "groups": groups}
