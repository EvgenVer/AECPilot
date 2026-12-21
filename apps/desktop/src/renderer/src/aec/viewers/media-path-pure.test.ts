import { describe, expect, it } from 'vitest'

import { renderMediaTags } from '../../donor/lib/chat-messages/parts'

import { endsWithFileName, mediaLinePaths, pathContinuation } from './media-path-pure'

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

  it('the library reads the whole path of a MEDIA line', () => {
    expect(
      mediaLinePaths(
        ['Готово:', '', `MEDIA:${DWG}`, '  `MEDIA:D:/a b/c.dxf`', 'MEDIA:D:/x y'].join('\n')
      )
    ).toEqual([DWG, 'D:/a b/c.dxf'])
  })
})
