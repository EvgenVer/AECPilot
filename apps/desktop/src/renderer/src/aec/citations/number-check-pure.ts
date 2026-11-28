// Сверка чисел ответа с процитированными местами (задача T96, SPEC UR65).
//
// Когда агент отвечает по документам, число с единицей в ответе («защитный слой
// 30 мм») должно найтись в тексте того, на что ответ ссылается. Если его там нет,
// под ответом встаёт пометка «Не найдены в источниках: 30 мм (в документе —
// 25 мм)». Ответ не переписывается (как и при UR26), а пометка значит «нет в
// источниках», а не «неверно»: число, которое агент посчитал сам, её тоже
// получает — и это правда, в документах его нет.
//
// Только чистые функции: извлечение чисел, сверка, выбор соседа. Тексты мест
// приходят из `aec-rag check-quotes` (поле `sources`), из индекса, а не из ответа.

import type { CitedSource } from '../../../../shared/ipc'

import { parseCitations, type Citation } from './citation-pure'

export type FoundNumber = {
  /** Как число написано: «30 мм», «1 200 кг», «B25» не входит — это класс, а не величина. */
  text: string
  /** Как оно стоит в тексте, буква в букву: по нему пометка находит свой ответ в ленте. */
  raw: string
  value: number
  /** Единица в одном написании: «м2» и «м²» — одно и то же. */
  unit: string
  start: number
  end: number
}

export type NumberNote = {
  /** Число ответа, которого нет в источниках. */
  text: string
  /** Как это число написано в ответе. */
  raw: string
  /** Ближайшее по величине число той же единицы из документа, если нашлось. */
  documentText?: string
  /** Место, которое открывает щелчок по пометке. */
  citation?: Citation
}

// Длинные написания раньше коротких: иначе «мм» прочитается как «м», а «кН·м» как «кН».
const UNIT_SPELLINGS: [string, string][] = [
  ['кН·м', 'кН·м'],
  ['кН*м', 'кН·м'],
  ['кНм', 'кН·м'],
  ['кН/м²', 'кН/м²'],
  ['кН/м2', 'кН/м²'],
  ['кН/м', 'кН/м'],
  ['кг/м³', 'кг/м³'],
  ['кг/м3', 'кг/м³'],
  ['кВ·А', 'кВ·А'],
  ['кВА', 'кВ·А'],
  ['МПа', 'МПа'],
  ['кПа', 'кПа'],
  ['кВт', 'кВт'],
  ['мм²', 'мм²'],
  ['мм2', 'мм²'],
  ['мм', 'мм'],
  ['см²', 'см²'],
  ['см2', 'см²'],
  ['см', 'см'],
  ['дм', 'дм'],
  ['км', 'км'],
  ['м²', 'м²'],
  ['м2', 'м²'],
  ['м³', 'м³'],
  ['м3', 'м³'],
  ['мкм', 'мкм'],
  ['кН', 'кН'],
  ['кг', 'кг'],
  ['тс', 'тс'],
  ['Па', 'Па'],
  ['кВ', 'кВ'],
  ['Вт', 'Вт'],
  ['мА', 'мА'],
  ['°C', '°C'],
  ['°С', '°C'],
  ['℃', '°C'],
  ['%', '%'],
  ['°', '°'],
  ['сут', 'сут'],
  ['мин', 'мин'],
  ['шт', 'шт'],
  ['м', 'м'],
  ['т', 'т'],
  ['В', 'В'],
  ['А', 'А']
]
// Однобуквенных «с», «ч», «л» нет намеренно: «12 с учётом», «в 3 ч дня» — это
// предлог и сокращение, а не секунды и часы, и пометка на них была бы ложной.

const UNIT_CANON = new Map(UNIT_SPELLINGS)

/** Одна величина в разных единицах: 30 мм и 3 см — одно и то же число. */
const SCALE: Record<string, [dimension: string, factor: number]> = {
  мкм: ['length', 1e-6],
  мм: ['length', 1e-3],
  см: ['length', 1e-2],
  дм: ['length', 1e-1],
  м: ['length', 1],
  км: ['length', 1e3],
  'мм²': ['area', 1e-6],
  'см²': ['area', 1e-4],
  'м²': ['area', 1],
  кг: ['mass', 1],
  т: ['mass', 1e3],
  Па: ['pressure', 1],
  кПа: ['pressure', 1e3],
  МПа: ['pressure', 1e6],
  Вт: ['power', 1],
  кВт: ['power', 1e3]
}

function escapeRe(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

const UNIT_RE = UNIT_SPELLINGS.map(([spelling]) => escapeRe(spelling)).join('|')
// Число: целое с пробелами-разделителями тысяч («1 200»), с дробью через запятую
// или точку. Перед ним не буква, не цифра и не дробная часть («B25», «2.5» внутри
// «12.5»), после единицы — не буква (иначе «5 мест» станет «5 м»).
const NUMBER = String.raw`\d{1,3}(?:[  ]\d{3})+(?![\d])|\d+`
const FRACTION = String.raw`(?:[.,]\d+)?`
const VALUE = String.raw`(?:${NUMBER})${FRACTION}`
const NUMBER_RE = new RegExp(
  String.raw`(?<![\p{L}\d.,])(${VALUE})(?:\s*[–—-]\s*(${VALUE}))?[  ]?(${UNIT_RE})(?![\p{L}\d])`,
  'dgu'
)

function parseValue(text: string): number {
  return Number(text.replace(/[  ]/g, '').replace(',', '.'))
}

/** Все числа с единицами в тексте. Диапазон «20–30 мм» даёт два числа: 20 мм и 30 мм. */
export function extractNumbers(text: string): FoundNumber[] {
  const found: FoundNumber[] = []
  if (!text) return found
  for (const match of text.matchAll(NUMBER_RE)) {
    const spelling = match[3] ?? ''
    const unit = UNIT_CANON.get(spelling) ?? spelling
    const end = match.index + match[0].length
    for (const group of [1, 2]) {
      const value = match[group]
      const span = match.indices?.[group]
      if (!value || !span) continue
      const stop = group === 2 || !match[2] ? end : span[1]
      found.push({
        text: `${value} ${unit}`,
        raw: text.slice(span[0], stop),
        value: parseValue(value),
        unit,
        start: span[0],
        end: stop
      })
    }
  }
  return found.filter((number) => Number.isFinite(number.value))
}

function base(number: FoundNumber): [string, number] {
  const scale = SCALE[number.unit]
  return scale ? [scale[0], number.value * scale[1]] : [number.unit, number.value]
}

function same(a: FoundNumber, b: FoundNumber): boolean {
  const [dimensionA, valueA] = base(a)
  const [dimensionB, valueB] = base(b)
  if (dimensionA !== dimensionB) return false
  return Math.abs(valueA - valueB) <= 1e-9 * Math.max(1, Math.abs(valueA))
}

/** Ближайшее по величине число той же величины — то, что человек сравнит глазами. */
function nearest(number: FoundNumber, candidates: readonly FoundNumber[]): FoundNumber | undefined {
  const [dimension, value] = base(number)
  let best: FoundNumber | undefined
  let bestDistance = Infinity
  for (const candidate of candidates) {
    const [candidateDimension, candidateValue] = base(candidate)
    if (candidateDimension !== dimension) continue
    const distance = Math.abs(candidateValue - value)
    if (distance < bestDistance) {
      best = candidate
      bestDistance = distance
    }
  }
  return best
}

function insideAny(number: FoundNumber, spans: readonly { start: number; end: number }[]): boolean {
  return spans.some((span) => number.start >= span.start && number.end <= span.end)
}

/** Сверка ответа с текстами процитированных мест.
 *
 * Число, найденное хоть в одном процитированном месте, — в порядке. Сосед для
 * пометки ищется сначала в месте ближайшей ссылки ПЕРЕД числом (так агент и
 * пишет: утверждение, потом ссылка — или ссылка, потом утверждение; берём
 * ближайшую), потом во всех местах. Числа внутри самих ссылок (номер страницы,
 * адрес ячейки) не сверяются. Одно число с одной единицей помечается один раз. */
export function checkNumbers(answer: string, sources: readonly CitedSource[]): NumberNote[] {
  const citations = parseCitations(answer)
  if (citations.length === 0 || sources.length === 0) return []

  const bySource = new Map<number, FoundNumber[]>()
  for (const source of sources) bySource.set(source.index, extractNumbers(source.text))
  const everything = [...bySource.values()].flat()

  const notes: NumberNote[] = []
  const told = new Set<string>()
  for (const number of extractNumbers(answer)) {
    if (insideAny(number, citations)) continue
    if (everything.some((candidate) => same(number, candidate))) continue
    const key = `${number.value}|${number.unit}`
    if (told.has(key)) continue
    told.add(key)

    const around = closestCitation(citations, number)
    const local = around ? (bySource.get(citations.indexOf(around)) ?? []) : []
    const neighbour = nearest(number, local) ?? nearest(number, everything)
    notes.push({
      text: number.text,
      raw: number.raw,
      documentText: neighbour?.text,
      citation: citationOf(neighbour, local, around, bySource, citations)
    })
  }
  return notes
}

/** Щелчок открывает место, где лежит число-сосед; без соседа — ближайшую ссылку. */
function citationOf(
  neighbour: FoundNumber | undefined,
  local: readonly FoundNumber[],
  around: Citation | undefined,
  bySource: ReadonlyMap<number, readonly FoundNumber[]>,
  citations: readonly Citation[]
): Citation | undefined {
  if (!neighbour || local.includes(neighbour)) return around
  for (const [index, numbers] of bySource) {
    if (numbers.includes(neighbour)) return citations[index] ?? around
  }
  return around
}

/** Ссылка ближе всего к числу: предпочтительно перед ним, иначе первая после. */
function closestCitation(
  citations: readonly Citation[],
  number: FoundNumber
): Citation | undefined {
  const before = citations.filter((citation) => citation.end <= number.start)
  if (before.length) return before.at(-1)
  return citations.find((citation) => citation.start >= number.end)
}

/** Текст пометки: «30 мм (в документе — 25 мм)». */
export function noteLabel(note: NumberNote, inDocument: string): string {
  return note.documentText ? `${note.text} (${inDocument} — ${note.documentText})` : note.text
}
