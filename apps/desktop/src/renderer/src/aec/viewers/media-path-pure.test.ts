import { describe, expect, it } from 'vitest'

import { renderMediaTags } from '../../donor/lib/chat-messages/parts'

import { endsWithFileName, mediaTagPaths, mendedPath, pathContinuation } from './media-path-pure'

const DWG = 'D:/Проекты/ЖК Север/Расчёты КЖ/Узлы/рамка торца.dwg'

describe('MEDIA: with a space in the path (owner remark 2026-12-21)', () => {
  it('the donor cuts a drawing path at its first space (the bug this mends)', () => {
    const rendered = renderMediaTags(`MEDIA:${DWG}`)
    expect(rendered).toContain(encodeURIComponent('D:/Проекты/ЖК'))
    expect(rendered).not.toContain(encodeURIComponent('рамка торца.dwg'))
    expect(rendered.endsWith(' Север/Расчёты КЖ/Узлы/рамка торца.dwg')).toBe(true)
  })

  it('a file name ends with an extension; a folder does not', () => {
    expect(endsWithFileName('D:/a/рамка.dwg')).toBe(true)
    expect(endsWithFileName('D:/Проекты/ЖК')).toBe(false)
    expect(endsWithFileName('D:/a/Ред.2')).toBe(false)
  })

  it('the rest of the path runs to the first file name', () => {
    expect(pathContinuation(' Север/Расчёты КЖ/Узлы/рамка торца.dwg')).toBe(
      ' Север/Расчёты КЖ/Узлы/рамка торца.dwg'
    )
    expect(pathContinuation(' КЖ/v1.2 итог/рамка.dxf — проверьте.')).toBe(' КЖ/v1.2 итог/рамка.dxf')
    expect(pathContinuation(' КЖ/рамка.ifc.\nДалее текст.pdf')).toBe(' КЖ/рамка.ifc')
    expect(pathContinuation(' a.b/c.dwg')).toBe(' a.b/c.dwg')
    expect(pathContinuation(' просто слова')).toBeNull()
    expect(pathContinuation('КЖ/рамка.dwg')).toBeNull()
  })

  it('the library reads the whole path of every MEDIA tag', () => {
    expect(
      mediaTagPaths(
        [
          'Готово:',
          '',
          `MEDIA:${DWG}`,
          '  `MEDIA:D:/a b/c.dxf`',
          'Сохранил MEDIA:D:/x y/план этажа.dwg, проверьте.',
          'MEDIA:D:/x y',
          'MEDIA:D:/q/лист.pdf.'
        ].join('\n')
      )
    ).toEqual([DWG, 'D:/a b/c.dxf', 'D:/x y/план этажа.dwg', 'D:/q/лист.pdf'])
  })

  it('a folder with a dot before the space is mended only by more path (review 2026-12-21)', () => {
    expect(mendedPath('D:/Объекты/ул.Ленина', ' 5/Узлы/рамка.dwg')).toBe(
      'D:/Объекты/ул.Ленина 5/Узлы/рамка.dwg'
    )
    expect(mendedPath('D:/a/рамка.dwg', ' и лист 2.pdf')).toBeNull()
    expect(mendedPath('D:/a/x.dwg', ' и D:/b/y.dwg')).toBeNull()
    expect(mendedPath('D:/a/План', ' этажа.dwg')).toBe('D:/a/План этажа.dwg')
  })

  it('a path from the project folder is mended as well (T159)', () => {
    expect(mendedPath('out/План', ' этажа.dwg')).toBe('out/План этажа.dwg')
    expect(mendedPath('Отчёт', ' КР/Записка КР.docx готова')).toBe('Отчёт КР/Записка КР.docx')
    expect(mendedPath('Объекты/ул', '. Ленина, д. 5/смета.xlsx')).toBe(
      'Объекты/ул. Ленина, д. 5/смета.xlsx'
    )
    expect(mendedPath('a/Том.КР', ' новый.вариант 2/Лист 1.pdf')).toBe(
      'a/Том.КР новый.вариант 2/Лист 1.pdf'
    )
  })

  it('a whole path takes nothing from the sentence after it (T159)', () => {
    expect(mendedPath('out/a.docx', ' и ещё out/b.docx')).toBeNull()
    expect(mendedPath('Отчёт', ' готов.docx')).toBeNull()
    expect(mendedPath('out/a', ' MEDIA:out/b c.docx')).toBeNull()
    expect(mendedPath('https://a.b/c', ' d/e.docx')).toBeNull()
  })
})
