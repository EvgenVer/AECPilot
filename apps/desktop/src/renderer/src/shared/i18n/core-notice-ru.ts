// The core speaks English in its progress notices (`_emit_diagnostic_status`, `_emit_diagnostic_wait`
// of its `agent/`), whatever the language of the window. The ones a person meets when the network or
// the provider fails, and while a long chat is compacted, are said here in Russian; an unknown line
// stays as it is. Text only: nothing in the product reads these words back.

import { RU_PLURAL } from '../../donor/i18n/ru_plural'

type Say = (...parts: string[]) => string

const attempts = (n: string): string => `${n} ${RU_PLURAL(n, 'попытки', 'попыток', 'попыток')}`

const LINES: readonly (readonly [RegExp, Say])[] = [
  [
    /Waiting for network — can't reach (\S+)\. The turn continues by itself when it's back \(up to (\d+) min\)/,
    (hop, minutes) =>
      `Нет связи с ${hop}. Работа продолжится сама, когда связь появится (ждём до ${minutes} мин)`
  ],
  [
    /Network wait limit reached after (\d+) min — giving up the wait\./,
    (minutes) => `Связи нет уже ${minutes} мин — ожидание прекращено.`
  ],
  [/Network back after (\d+)s — continuing\./, (s) => `Связь вернулась через ${s} с — продолжаю.`],
  [
    /Provider temporarily unavailable — retrying automatically in (\d+)s \(cycle (\d+)\/(\d+)\)/,
    (s, at, of) => `Сервис модели временно недоступен — повтор через ${s} с (${at} из ${of})`
  ],
  [
    /Automatic recovery gave up after (\d+) cycles — the provider is still unavailable\./,
    (n) => `Сервис модели не ответил после ${attempts(n)} — автоматические повторы прекращены.`
  ],
  [
    /Automatic recovery stopped — the wait was cancelled\./,
    () => 'Автоматические повторы остановлены: ожидание отменено.'
  ],
  [
    /Retrying in ([\d.]+)s \(attempt (\d+)\/(\d+)\)(?:\.\.\.)?/,
    (s, at, of) => `Повтор через ${s} с (${at} из ${of})`
  ],
  [
    /waiting on provider — retrying in (\d+)s \(attempt (\d+)\/(\d+)\)/,
    (s, at, of) => `Сервис модели не отвечает — повтор через ${s} с (${at} из ${of})`
  ],
  [
    /the free model is busy — retrying in (\d+)s \(attempt (\d+)\/(\d+)\)/,
    (s, at, of) => `Бесплатная модель занята — повтор через ${s} с (${at} из ${of})`
  ],
  [/API failed after (\d+) retries — /, (n) => `Модель не ответила после ${attempts(n)} — `],
  [
    /Rate limited after (\d+) (?:attempt|retries) — /,
    (n) => `Превышен лимит запросов после ${attempts(n)} — `
  ],
  [
    /Billing or credits exhausted — switching to fallback provider(?:\.\.\.)?/,
    () => 'Закончились средства у сервиса модели — перехожу на запасной'
  ],
  [/Billing or credits exhausted — /, () => 'Закончились средства у сервиса модели — '],
  [
    /Provider unreachable — switching to fallback provider(?:\.\.\.)?/,
    () => 'Сервис модели недоступен — перехожу на запасной'
  ],
  [
    /Rate limited — switching to fallback provider(?:\.\.\.)?/,
    () => 'Превышен лимит запросов — перехожу на запасной сервис'
  ],
  [
    /The model provider didn't answer after all retries\. Send \/retry, or switch models with \/model\./,
    () => 'Сервис модели так и не ответил. Отправьте /retry или выберите другую модель.'
  ],
  [/No response from provider for (\d+)s/, (s) => `Сервис модели не отвечает ${s} с`],
  [
    /no (?:response from|output from) provider (?:in|for) (\d+)s — reconnecting(?:\.\.\.)?/,
    (s) => `Сервис модели молчит ${s} с — переподключаюсь`
  ],
  [
    /The model declined to respond to this request \(safety refusal\)\./,
    () => 'Модель отказалась отвечать на этот запрос по своим правилам безопасности.'
  ],
  [
    /Compacting context — still summarizing earlier conversation so I can continue(?:\.\.\.)?/i,
    () => 'Сжимаю чат — ещё обобщаю начало разговора'
  ],
  [
    /Compacting context — summarizing earlier conversation so I can continue(?:\.\.\.)?/i,
    () => 'Сжимаю чат — обобщаю начало разговора, чтобы продолжить'
  ],
  [
    /Context too large \(~([\d,]+) tokens\) — compressing \((\d+)\/(\d+)\)(?:\.\.\.)?/,
    (tokens, at, of) =>
      `Чат стал слишком длинным (около ${spaced(tokens)} токенов) — сжимаю (${at} из ${of})`
  ],
  [
    /Compressed (\d+) → (\d+) messages, retrying(?:\.\.\.)?/,
    (from, to) => `Сжато: сообщений было ${from}, стало ${to}. Продолжаю`
  ],
  [
    /Compressed ~([\d,]+) → ~([\d,]+) tokens, retrying(?:\.\.\.)?/,
    (from, to) => `Сжато: токенов было около ${spaced(from)}, стало ${spaced(to)}. Продолжаю`
  ],
  [
    /Session compressed (\d+) times — accuracy may degrade\. Consider \/new to start fresh\./,
    (n) => `Чат сжимался уже ${n} раз — точность может снизиться. Лучше начать новый.`
  ],
  [
    /The conversation is too long for the model \(([\d,]+) tokens\) and cannot be shrunk further\./,
    (tokens) =>
      `Чат слишком длинный для модели (${spaced(tokens)} токенов), сжать его сильнее нельзя.`
  ],
  [
    /Iteration budget exhausted \((\d+)\/(\d+)\)/,
    (at, of) => `Исчерпан предел шагов за один ход (${at} из ${of})`
  ],
  [
    /Reached maximum iterations \((\d+)\)\. Requesting summary(?:\.\.\.)?/,
    (n) => `Достигнут предел в ${n} шагов — прошу итог`
  ],
  [/; press Esc to stop/, () => '; Esc — остановить']
]

function spaced(tokens: string): string {
  return tokens.replaceAll(',', ' ')
}

/** The notice in Russian, or as it came. */
export function coreNoticeRu(text: string): string {
  if (!/[a-z]{3}/i.test(text)) return text
  let said = text
  for (const [pattern, say] of LINES) {
    said = said.replace(pattern, (_whole, ...parts: unknown[]) =>
      say(...parts.filter((part): part is string => typeof part === 'string').slice(0, 3))
    )
  }
  return said
}
