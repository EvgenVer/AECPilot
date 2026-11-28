// Task T101: where a task attachment points, never outside the project or its sources.

import path from 'node:path'

import { describe, expect, it } from 'vitest'

import {
  attachmentFor,
  attachmentPath,
  copyTarget,
  mergeAttachments,
  runsWhenOpened
} from './attachments-pure'

const VAULT = path.resolve('/work/Проект')
const SOURCE = { id: 'src-1', root_path: path.resolve('/archive/КЖ') }

describe('task attachments', () => {
  it('keeps a project file and a source file as paths, refuses anything else', () => {
    expect(attachmentFor(path.join(VAULT, 'КЖ', 'узел.pdf'), VAULT, [SOURCE])).toEqual({
      source: 'project',
      path: 'КЖ/узел.pdf'
    })
    expect(attachmentFor(path.join(SOURCE.root_path, 'лист 3.dwg'), VAULT, [SOURCE])).toEqual({
      source: 'src-1',
      path: 'лист 3.dwg'
    })
    expect(attachmentFor(path.resolve('/elsewhere/a.pdf'), VAULT, [SOURCE])).toBeNull()
    expect(attachmentFor(path.join(VAULT, '.aecpilot', 'index.db'), VAULT, [SOURCE])).toBeNull()
    expect(attachmentFor(VAULT, VAULT, [SOURCE])).toBeNull()
  })

  it('resolves an attachment back, and never above its root', () => {
    expect(attachmentPath({ source: 'src-1', path: 'лист 3.dwg' }, VAULT, [SOURCE])).toBe(
      path.join(SOURCE.root_path, 'лист 3.dwg')
    )
    expect(attachmentPath({ source: 'project', path: '../секрет.txt' }, VAULT, [SOURCE])).toBeNull()
    expect(attachmentPath({ source: 'gone', path: 'a.pdf' }, VAULT, [SOURCE])).toBeNull()
  })

  it('does not repeat an attachment', () => {
    const one = { source: 'project', path: 'a.pdf' }
    expect(mergeAttachments([one], [one, { source: 'project', path: 'b.pdf' }])).toEqual([
      one,
      { source: 'project', path: 'b.pdf' }
    ])
  })
})

describe('a file from outside the project', () => {
  it('is copied into attachments/<task>/ under its own name, numbered on a clash', () => {
    const taken = new Set(['attachments/t-1/узел.pdf', 'attachments/t-1/узел (2).pdf'])
    expect(copyTarget('t-1', 'C:/Downloads/узел.pdf', (rel) => taken.has(rel))).toBe(
      'attachments/t-1/узел (3).pdf'
    )
    expect(copyTarget('t-1', 'C:/Downloads/план.dwg', () => false)).toBe('attachments/t-1/план.dwg')
  })

  it('a task id cannot lead the copy out of the folder', () => {
    expect(copyTarget('../../x', 'a.txt', () => false)).toBe('attachments/.._.._x/a.txt')
    expect(copyTarget('..', 'a.txt', () => false)).toBe('attachments/task/a.txt')
  })
})

describe('runsWhenOpened (review T107)', () => {
  it('names programs and scripts, not documents', () => {
    expect(runsWhenOpened('D:/p/setup.EXE')).toBe(true)
    expect(runsWhenOpened('D:/p/run.bat')).toBe(true)
    expect(runsWhenOpened('D:/p/link.lnk')).toBe(true)
    expect(runsWhenOpened('D:/p/КЖ/лист 3.pdf')).toBe(false)
    expect(runsWhenOpened('D:/p/README')).toBe(false)
  })
})
