// The core's ready-made personalities in the window's language (task T128, UR72).
//
// Their window builds the label from the name in the config («Concise»), and `/personality `
// shows the first words of the English prompt. A personality the person made keeps its own name
// and description: those are theirs.
import { activeAecLocale } from '../../shared/i18n/aec-translate'

const READY_MADE_RU: Record<string, { label: string; meta: string }> = {
  helpful: { label: 'Дружелюбная', meta: 'обычная доброжелательная манера' },
  concise: { label: 'Краткая', meta: 'коротко и по делу' },
  technical: { label: 'Техническая', meta: 'подробно и точно' },
  creative: { label: 'Творческая', meta: 'предлагает неожиданные решения' },
  teacher: { label: 'Учитель', meta: 'объясняет терпеливо, с примерами' }
}

const readyMade = (name: string): { label: string; meta: string } | undefined =>
  activeAecLocale() === 'ru' && Object.hasOwn(READY_MADE_RU, name) ? READY_MADE_RU[name] : undefined

/** `label` — what their code built from the name; kept for every name that is not the core's. */
export function aecPersonalityLabel(name: string, label: string): string {
  return readyMade(name)?.label ?? label
}

interface CompletionRow {
  text?: unknown
  meta?: unknown
}

/** The rows of `complete.slash` for `/personality …`. The core's own prompts start with «You are»,
 *  so a person's personality under the same name keeps its description. */
export function withPersonalityMeta<T>(text: unknown, answer: T): T {
  const items = (answer as { items?: unknown } | null)?.items
  if (typeof text !== 'string' || !/^\/personality\s/i.test(text) || !Array.isArray(items))
    return answer
  return {
    ...answer,
    items: (items as CompletionRow[]).map((item) => {
      const name = typeof item?.text === 'string' ? item.text.trim() : ''
      if (name === 'none' && activeAecLocale() === 'ru') return { ...item, meta: 'без личности' }
      const ready = readyMade(name)
      return ready && String(item.meta ?? '').startsWith('You are')
        ? { ...item, meta: `${ready.label.toLowerCase()}: ${ready.meta}` }
        : item
    })
  }
}
