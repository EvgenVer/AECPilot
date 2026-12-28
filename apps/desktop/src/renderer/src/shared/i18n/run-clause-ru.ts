// The grey line that stands for a run of tool calls — «Просмотрено: 3 файла, выполнено:
// 5 команд». Hermes builds it in English inside `tool/run-summary.ts`, verb first and the noun
// counted, which no phrase table can carry into Russian (edit [2] of the donor zone).
import { RU_PLURAL } from '../../donor/i18n/ru_plural'
import { activeAecLocale } from './aec-translate'

const RU: Record<string, { noun: [string, string, string]; past: string; present: string }> = {
  analyze: {
    noun: ['изображение', 'изображения', 'изображений'],
    past: 'Разобрано',
    present: 'Разбирает'
  },
  browse: { noun: ['страница', 'страницы', 'страниц'], past: 'Открыто', present: 'Открывает' },
  delegate: { noun: ['задача', 'задачи', 'задач'], past: 'Поручено', present: 'Поручает' },
  edit: { noun: ['файл', 'файла', 'файлов'], past: 'Изменено', present: 'Изменяет' },
  explore: { noun: ['файл', 'файла', 'файлов'], past: 'Просмотрено', present: 'Просматривает' },
  interact: {
    noun: ['действие в браузере', 'действия в браузере', 'действий в браузере'],
    past: 'Выполнено',
    present: 'Выполняет'
  },
  other: {
    noun: ['инструмент', 'инструмента', 'инструментов'],
    past: 'Использовано',
    present: 'Использует'
  },
  read: { noun: ['страница', 'страницы', 'страниц'], past: 'Прочитано', present: 'Читает' },
  run: { noun: ['команда', 'команды', 'команд'], past: 'Выполнено', present: 'Выполняет' },
  search: { noun: ['запрос', 'запроса', 'запросов'], past: 'Поиск', present: 'Ищет' }
}

/** The verb alone — the status line before a tool starts; null leaves their English. */
export function aecRunVerb(category: string): string | null {
  return activeAecLocale() === 'ru' ? (RU[category]?.present ?? null) : null
}

/** One clause of the line; null leaves their English. */
export function aecRunClause(
  category: string,
  live: boolean,
  target: string,
  count: number
): string | null {
  const copy = activeAecLocale() === 'ru' ? RU[category] : undefined
  if (!copy) return null
  const verb = live ? copy.present : copy.past
  if (target && (live || category !== 'run')) return `${verb}: ${target}`
  return `${verb}: ${count} ${RU_PLURAL(count, ...copy.noun)}`
}
