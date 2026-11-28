// Пометки о числах ответа, которых нет в источниках (задача T96, SPEC UR65).
//
// Ключ — текст ответа целиком: пометка принадлежит ответу, а не ссылке (в отличие
// от выдержек, UR26), потому что число агент мог посчитать сам, и стоит оно
// «под ответом». Где этот ответ в ленте, решает `number-notes-host`.

import { atom } from 'nanostores'

import type { NumberNote } from './number-check-pure'

export type AnswerNotes = { answer: string; notes: NumberNote[] }

/** Сколько ответов помнить. Старые уходят: лента их давно прокрутила, а держать
 * все ответы сеанса в памяти окна незачем. */
const KEEP = 50

export const $numberNotes = atom<AnswerNotes[]>([])

export function rememberNumberNotes(answer: string, notes: readonly NumberNote[]): void {
  if (notes.length === 0) return
  const rest = $numberNotes.get().filter((entry) => entry.answer !== answer)
  $numberNotes.set([...rest, { answer, notes: [...notes] }].slice(-KEEP))
}

export function forgetNumberNotes(): void {
  $numberNotes.set([])
}
