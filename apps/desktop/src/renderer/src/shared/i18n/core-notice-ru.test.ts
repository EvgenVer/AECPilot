import { describe, expect, it } from 'vitest'

import { coreNoticeRu } from './core-notice-ru'

describe('the progress notices of the core in Russian', () => {
  it('says that the network is gone and that the turn goes on by itself', () => {
    expect(
      coreNoticeRu(
        "🌐 Waiting for network — can't reach api.example.com:443. The turn continues by itself when it's back (up to 360 min); press Esc to stop"
      )
    ).toBe(
      '🌐 Нет связи с api.example.com:443. Работа продолжится сама, когда связь появится (ждём до 360 мин); Esc — остановить'
    )
    expect(coreNoticeRu('🌐 Network back after 42s — continuing.')).toBe(
      '🌐 Связь вернулась через 42 с — продолжаю.'
    )
  })

  it('keeps the reason of the provider behind our words', () => {
    expect(coreNoticeRu('❌ API failed after 3 retries — HTTP 503: overloaded')).toBe(
      '❌ Модель не ответила после 3 попыток — HTTP 503: overloaded'
    )
  })

  it('translates the notices of compaction', () => {
    expect(coreNoticeRu('🗜️ Context too large (~210,400 tokens) — compressing (1/3)...')).toBe(
      '🗜️ Чат стал слишком длинным (около 210 400 токенов) — сжимаю (1 из 3)'
    )
  })

  it('leaves an unknown line and a Russian one alone', () => {
    expect(coreNoticeRu('Something new happened')).toBe('Something new happened')
    expect(coreNoticeRu('Читаю файл')).toBe('Читаю файл')
  })
})
