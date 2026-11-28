// Где в ленте стоит пометка о числах (задача T96, SPEC UR65).
//
// Под ответом у донора нет области для вклада (их области — палитра, маршруты,
// директивы внутри текста), а править их сообщение нельзя (правило донорской
// зоны). Поэтому пометка ставится снаружи: этот компонент живёт в нашем дереве,
// находит в ленте корень ответа и выводит пометку порталом в свой узел сразу
// после текста ответа. Портал, а не отдельный `createRoot`, — чтобы пометка
// говорила на языке интерфейса и шла за его сменой: язык держит провайдер нашего
// дерева.
//
// Ответ узнаётся по тексту: корень, в тексте которого есть все помеченные числа
// так, как они написаны в ответе. Лента донора перемонтирует сообщения (смена
// сеанса, прокрутка длинной ленты), поэтому поиск повторяется при каждом
// изменении ленты; узел, выпавший из документа, создаётся заново. Ответ другого
// сеанса просто не найдётся — и пометки там не будет.
//
// Свой узел ставится вне `aui_assistant-message-content`: их правила стилей
// `:last-child` смотрят внутрь текста, и чужой узел там сдвинул бы отступы.

import { useStore } from '@nanostores/react'
import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'

import { NumberNotes } from './NumberNotes'
import { $numberNotes, type AnswerNotes } from './number-notes'

const ROOT = '[data-slot="aui_assistant-message-root"]'
const CONTENT = '[data-slot="aui_assistant-message-content"]'
const HOST_ATTR = 'data-aec-number-notes-host'

function squeeze(text: string): string {
  return text.replace(/\s+/g, '')
}

function hostFor(root: Element): HTMLElement | null {
  const content = root.querySelector(CONTENT)
  if (!content) return null
  const next = content.nextElementSibling
  if (next instanceof HTMLElement && next.hasAttribute(HOST_ATTR)) return next
  const host = document.createElement('div')
  host.setAttribute(HOST_ATTR, '')
  content.after(host)
  return host
}

/** Какому корню ленты принадлежит каждый запомненный ответ. Новые ответы
 * выбирают первыми и с конца ленты: одинаковые числа в двух ответах достаются
 * последнему из них, а более старый ответ ищет среди оставшихся. */
export function placeNotes(
  entries: readonly AnswerNotes[],
  scope: ParentNode = document
): Map<AnswerNotes, HTMLElement> {
  const placed = new Map<AnswerNotes, HTMLElement>()
  if (entries.length === 0) return placed
  const roots = [...scope.querySelectorAll(ROOT)].reverse()
  const taken = new Set<Element>()
  for (const entry of [...entries].reverse()) {
    const wanted = entry.notes.map((note) => squeeze(note.raw))
    const root = roots.find((candidate) => {
      if (taken.has(candidate)) return false
      const text = squeeze(candidate.querySelector(CONTENT)?.textContent ?? '')
      return wanted.every((raw) => text.includes(raw))
    })
    if (!root) continue
    const host = hostFor(root)
    if (!host) continue
    taken.add(root)
    placed.set(entry, host)
  }
  return placed
}

function samePlaces(a: Map<AnswerNotes, HTMLElement>, b: Map<AnswerNotes, HTMLElement>): boolean {
  if (a.size !== b.size) return false
  for (const [entry, host] of a) if (b.get(entry) !== host) return false
  return true
}

export function NumberNotesHost(): React.JSX.Element | null {
  const entries = useStore($numberNotes)
  const [places, setPlaces] = useState<Map<AnswerNotes, HTMLElement>>(() => new Map())

  useEffect(() => {
    if (entries.length === 0) return
    let frame = 0
    const update = (): void => {
      frame = 0
      const next = placeNotes(entries)
      setPlaces((previous) => (samePlaces(previous, next) ? previous : next))
    }
    const schedule = (): void => {
      if (frame === 0) frame = requestAnimationFrame(update)
    }
    schedule()
    const observer = new MutationObserver(schedule)
    observer.observe(document.body, { childList: true, subtree: true, characterData: true })
    return () => {
      observer.disconnect()
      if (frame) cancelAnimationFrame(frame)
    }
  }, [entries])

  // Забытые ответы (новый проект, `forgetNumberNotes`) уходят сразу, не дожидаясь
  // следующего поиска по ленте.
  const shown = [...places].filter(([entry]) => entries.includes(entry))
  if (shown.length === 0) return null
  return (
    <>
      {shown.map(([entry, host]) =>
        createPortal(<NumberNotes notes={entry.notes} />, host, entry.answer)
      )}
    </>
  )
}
