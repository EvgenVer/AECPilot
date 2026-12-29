import { describe, expect, it } from 'vitest'

import { reportText } from './report-text-pure'

const text = (markdown: string): string => reportText(markdown, 'с.')

describe('отчёт для выгрузки в Word (T151, UR80)', () => {
  it('ссылка на источник читается словами: файл и страница', () => {
    expect(text('Бетон B25 [src: s1/РД/ТУ на плиту.pdf#p12](#cite).')).toBe(
      'Бетон B25 (ТУ на плиту.pdf, с. 12).'
    )
    expect(text('Бетон B25 [[src: s1/ТУ.pdf#p12]](#cite), сталь [src: s1/ТУ.pdf#p3].')).toBe(
      'Бетон B25 (ТУ.pdf, с. 12), сталь (ТУ.pdf, с. 3).'
    )
  })

  it('ссылки на файлы проекта и страницы вики остаются своим текстом', () => {
    expect(text('См. [ведомость](Расчёты/Ведомость.xlsx) и [[Плита П1|плиту]], [[Колонна]]')).toBe(
      'См. ведомость и плиту, Колонна'
    )
  })

  it('ссылка в сеть остаётся ссылкой', () => {
    const line = 'По [своду правил](https://example.com/sp_(63)).'
    expect(text(line)).toBe(line)
  })

  it('картинка рядом с отчётом остаётся, из чужой папки — подпись', () => {
    expect(text('![Схема](img/%D1%81%D1%85%D0%B5%D0%BC%D0%B0%201.png)')).toBe(
      '![Схема](<img/схема 1.png>)'
    )
    expect(text('![Схема](../img/a.png) ![Лого](https://example.com/a.png)')).toBe('Схема Лого')
  })

  it('номер из списка литературы не принимается за ссылку на сайт', () => {
    expect(text('Нагрузки по [3].').replaceAll('\u2060', '|')).toBe('Нагрузки по [|3].')
    const web = 'По [1].\n\n## Sources\n\n[1] https://example.com — СП'
    expect(text(web)).toBe(web)
  })

  it('обратная косая, которую ставит редактор, в Word не попадает', () => {
    expect(text('файл\\_1 \\- 5\\*2<br />')).toBe('файл_1 - 5\\*2 ')
  })

  it('знак в начале строки остаётся знаком, а не списком или заголовком', () => {
    for (const [source, shown] of [
      ['\\- 5 °C', '|- 5 °C'],
      ['  \\+ 0,5 мм', '  |+ 0,5 мм'],
      ['1\\. Бетон', '|1. Бетон'],
      ['2\\) Сталь', '|2) Сталь'],
      ['\\# 12 шт.', '|# 12 шт.'],
      ['\\> 30 МПа', '|> 30 МПа']
    ]) {
      expect(text(source).replaceAll('\u2060', '|')).toBe(shown)
    }
    expect(text('- пункт\n1. первый\n# Раздел')).toBe('- пункт\n1. первый\n# Раздел')
  })

  it('примеры кода не меняются', () => {
    const code = 'Пишите `[[Плита]]` и `a`:\n\n```\n[x](файл.md)\n```'
    expect(text(code)).toBe(code)
  })
})
