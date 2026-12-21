import { describe, expect, it } from 'vitest'

import { absoluteFrom, documentTargetFromHref } from './document-link-pure'
import { isLocalFileTarget } from './open-local-file'

describe('a file of this computer opened from an answer (T138)', () => {
  it('tells a file from a web address', () => {
    for (const file of ['file:///D:/a.png', 'D:\\a.png', 'D:/a b.png', '/d/a.png', './a.png']) {
      expect(isLocalFileTarget(file), file).toBe(true)
    }
    for (const address of ['https://a.ru/a.png', 'mailto:a@a.ru', 'javascript:alert(1)', '#a']) {
      expect(isLocalFileTarget(address), address).toBe(false)
    }
  })

  it('completes a path by the folder of the chat', () => {
    expect(absoluteFrom('D:\\Проект', './workspace/а б.png')).toBe('D:\\Проект\\workspace\\а б.png')
    expect(absoluteFrom('/srv/p/', 'a.png')).toBe('/srv/p/a.png')
    expect(absoluteFrom('D:\\Проект', 'C:/a.png')).toBe('C:/a.png')
    expect(absoluteFrom(null, 'a.png')).toBe('a.png')
  })

  it('keeps a «#» inside a file name', () => {
    expect(documentTargetFromHref('D:/П/Лист #1.pdf')).toBe('D:/П/Лист #1.pdf')
    expect(documentTargetFromHref('D:/П/a.pdf#page=3')).toBe('D:/П/a.pdf')
  })
})
