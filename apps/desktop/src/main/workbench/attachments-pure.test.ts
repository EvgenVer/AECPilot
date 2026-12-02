// Task T101: where a task attachment points, never outside the project or its sources.

import path from 'node:path'

import { describe, expect, it } from 'vitest'

import {
  attachmentFor,
  attachmentPath,
  copyTarget,
  droppedFileAllowed,
  mergeAttachments,
  opensAsDocument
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

describe('opensAsDocument (review T107, stage 5 security review)', () => {
  it('opens documents and drawings in their program', () => {
    for (const file of [
      'D:/p/КЖ/лист 3.pdf',
      'D:/p/узел.DWG',
      'D:/p/модель.ifc',
      'D:/p/ведомость.xlsx',
      'D:/p/записка.docx',
      'D:/p/фото.jpg',
      'D:/p/архив.zip'
    ]) {
      expect(opensAsDocument(file), file).toBe(true)
    }
  })

  it('shows everything else in its folder: programs, scripts, macros, images to mount', () => {
    for (const file of [
      'D:/p/setup.EXE',
      'D:/p/run.bat',
      'D:/p/link.lnk',
      // Not on the old blocklist (stage 5 security review):
      'D:/p/help.chm',
      'D:/p/tool.py',
      'D:/p/addin.xll',
      'D:/p/app.msix',
      'D:/p/disk.iso',
      'D:/p/disk.vhdx',
      'D:/p/q.search-ms',
      'D:/p/macro.docm',
      'D:/p/macro.xlsm',
      'D:/p/README'
    ]) {
      expect(opensAsDocument(file), file).toBe(false)
    }
  })

  it('refuses an alternate data stream named like a document', () => {
    expect(opensAsDocument('D:/p/report.exe::$DATA')).toBe(false)
    expect(opensAsDocument('D:/p/report.exe:x.pdf')).toBe(false)
  })
})

describe('droppedFileAllowed (stage 5 security review)', () => {
  const DATA = path.resolve('/AECPilot/data')
  it('takes a file the person dragged from their disk', () => {
    expect(droppedFileAllowed(path.resolve('/work/Проект/КЖ/лист.pdf'), [DATA])).toBe(true)
  })
  it('refuses a network path: resolving it would send the Windows sign-in hash', () => {
    expect(droppedFileAllowed('\\\\evil\\share\\a.pdf', [DATA])).toBe(false)
    expect(droppedFileAllowed('//evil/share/a.pdf', [DATA])).toBe(false)
  })
  it('refuses the program’s own data: keys and sign-ins never go into a project', () => {
    expect(droppedFileAllowed(path.join(DATA, 'profile', 'auth.json'), [DATA])).toBe(false)
    expect(droppedFileAllowed(DATA, [DATA])).toBe(false)
  })
  it('refuses a link or a short name that leads into the program’s data (full review M3)', () => {
    const link = path.resolve('/work/Проект/ссылка.env')
    const short = path.resolve('/AECPIL~1/data/profile/.env')
    const real = (p: string): string =>
      p === link || p === short ? path.join(DATA, 'profile', '.env') : p
    expect(droppedFileAllowed(link, [DATA], real)).toBe(false)
    expect(droppedFileAllowed(short, [DATA], real)).toBe(false)
    expect(droppedFileAllowed(path.resolve('/work/Проект/КЖ/лист.pdf'), [DATA], real)).toBe(true)
  })
})
