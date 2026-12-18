import { afterEach, describe, expect, it } from 'vitest'

import { BUILTIN_PERSONALITIES } from '../../donor/lib/personalities'
import { bindAecLocale } from '../../shared/i18n/aec-translate'

import { aecPersonalityLabel, withPersonalityMeta } from './labels'

const speak = (locale: string): void => bindAecLocale(() => locale)

afterEach(() => speak('ru'))

describe('personalities in the window language (T128, UR72)', () => {
  it('every ready-made one has a Russian name, and no joke is offered', () => {
    speak('ru')
    expect(BUILTIN_PERSONALITIES).toEqual([
      'helpful',
      'concise',
      'technical',
      'creative',
      'teacher'
    ])
    for (const name of BUILTIN_PERSONALITIES) {
      expect(aecPersonalityLabel(name, name), name).toMatch(/[а-я]/i)
    }
    expect(aecPersonalityLabel('прораб', 'Прораб')).toBe('Прораб')
    speak('en')
    expect(aecPersonalityLabel('concise', 'Concise')).toBe('Concise')
  })

  it('`/personality` explains the core’s rows in Russian and leaves the person’s alone', () => {
    speak('ru')
    const answer = {
      replace_from: 13,
      items: [
        { text: 'none', meta: 'clear personality overlay' },
        { text: 'concise', meta: 'You are a concise assistant. Keep responses brief...' },
        { text: 'teacher', meta: 'мой учитель' },
        { text: 'прораб', meta: 'говорит как прораб' }
      ]
    }
    expect(withPersonalityMeta('/personality ', answer).items.map((row) => row.meta)).toEqual([
      'без личности',
      'краткая: коротко и по делу',
      'мой учитель',
      'говорит как прораб'
    ])
    expect(withPersonalityMeta('/model ', answer)).toBe(answer)
  })
})
