// Продолжение `no-hermes.test.ts`: словари, которые новый вид держит рядом с экранами
// (`*-copy.ts`). Отдельно и под jsdom, потому что вместе со словарём загружается экран.

import { describe, expect, it } from 'vitest'

import { BOTS_LOCALES } from '../../donor/plugins/hermes-bots/i18n'
import { BOTS_REDESIGN_WORDING } from '../../donor/plugins/hermes-bots/redesign-wording'
import { KANBAN_LOCALES } from '../../donor/plugins/kanban/i18n'
import { mentions } from './no-hermes-scan'

describe('в интерфейсе нет чужого имени', () => {
  it('словари экранов нового вида — ни одной строки', async () => {
    const modules = import.meta.glob('../../donor/**/*copy*.{ts,tsx}')
    const found: string[] = []
    let dictionaries = 0
    for (const [path, load] of Object.entries(modules)) {
      if (/\.test\.|i18n\/redesign-copy/.test(path)) continue
      for (const [name, value] of Object.entries((await load()) as Record<string, unknown>)) {
        const own =
          typeof value === 'function' && 'namespace' in value && 'english' in value
            ? (value as unknown as (locale: string) => unknown)
            : value && typeof value === 'object' && 'ru' in value && 'en' in value
              ? (locale: string) => (value as Record<string, unknown>)[locale]
              : null
        if (!own) continue
        dictionaries += 1
        for (const locale of ['en', 'ru']) {
          found.push(...mentions(own(locale)).map((text) => `${path} ${name} ${locale} ${text}`))
        }
      }
    }
    expect(dictionaries).toBeGreaterThan(20)
    expect(found).toEqual([])
  }, 180_000)

  it.each(['en', 'ru'])('словари чатов с агентами и доски, %s — ни одной строки', (locale) => {
    const tables = { BOTS_LOCALES, BOTS_REDESIGN_WORDING, KANBAN_LOCALES }
    for (const table of Object.values(tables) as Record<string, unknown>[]) {
      expect(mentions(table[locale])).toEqual([])
    }
  })
})
