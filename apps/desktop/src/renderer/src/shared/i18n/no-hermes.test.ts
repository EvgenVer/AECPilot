// Имени чужого продукта в интерфейсе нет (требование владельца 2026-08-20).
//
// Проверка мерит не наш код, а СОБРАННЫЙ каталог — тот самый, из которого
// интерфейс берёт каждую подпись, подсказку и сообщение об ошибке. Так она
// переживает перенос донора: их новая строка с их именем провалит этот тест, а
// не тихо появится на экране.
//
// Отдельно проверяется русский: он частичный, и непереведённый ключ обязан
// падать на НАШУ английскую строку, а не на их.

import { describe, expect, it } from 'vitest'

import { TRANSLATIONS } from '../../donor/i18n/catalog'
import { redesignCatalog } from '../../donor/i18n/redesign'
import { aecLocales } from './aec-catalog'
import { UI_LOCALES } from './index'
import { mentions } from './no-hermes-scan'

describe('в интерфейсе нет чужого имени', () => {
  it('английский каталог — ни одной строки', () => {
    expect(mentions(TRANSLATIONS.en)).toEqual([])
  })

  it('русский каталог — ни одной строки, включая непереведённые ключи', () => {
    expect(mentions(TRANSLATIONS.ru)).toEqual([])
  })

  // Новый вид (0.3) держит свои слова отдельно: поверх каталога и словарями рядом с экранами.
  it.each(['en', 'ru'] as const)('слова нового вида, %s — ни одной строки', (locale) => {
    expect(mentions(redesignCatalog(locale, TRANSLATIONS[locale]))).toEqual([])
  })

  it('каталог наших собственных поверхностей — тоже', () => {
    expect(mentions(aecLocales)).toEqual([])
  })

  it('предлагаются только языки, каталоги которых проверены (SPEC C7)', () => {
    // Их японский, китайский и арабский каталоги называют их продукт, и переписывать
    // четыре чужих перевода незачем: по SPEC интерфейс — английский и русский.
    expect(UI_LOCALES.map((locale) => locale.id).sort()).toEqual(['en', 'ru'])
  })
})
