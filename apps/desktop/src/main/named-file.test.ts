import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { findByTail, findNamedFile } from './named-file'

let root = ''
const put = (rel: string): string => {
  const path = join(root, ...rel.split('/'))
  mkdirSync(dirname(path), { recursive: true })
  writeFileSync(path, 'x')
  return path
}
const find = (target: unknown, base = root) => findNamedFile(target, [base, root], root, () => true)

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'aecpilot named '))
})
afterEach(() => rmSync(root, { recursive: true, force: true }))

describe('findNamedFile (T159)', () => {
  it.each([
    'Отчёт КР',
    'Отчёт (черновик)',
    '100% готово',
    'Лист #1',
    'ул. Ленина, д. 5',
    'Том [1]'
  ])('finds a file in the folder «%s» by a relative and a full path', async (folder) => {
    const path = put(`${folder}/Записка КР.docx`)
    expect(await find(`${folder}/Записка КР.docx`)).toEqual({
      ok: true,
      absPath: path,
      kind: 'file'
    })
    expect(await find(path)).toMatchObject({ absPath: path, kind: 'file' })
    expect(await find(path.replace(/\\/g, '/'))).toMatchObject({ absPath: path, kind: 'file' })
  })

  it('an encoded address and a name that really holds %20 are both found', async () => {
    const plain = put('Отчёт КР/a b.docx')
    const literal = put('Скачано/Отчёт%20КР.docx')
    expect(await find(encodeURI('Отчёт КР/a b.docx'))).toMatchObject({ absPath: plain })
    expect(await find('Скачано/Отчёт%20КР.docx')).toMatchObject({ absPath: literal })
  })

  it('a path counted from the project is found while the chat stands in a subfolder', async () => {
    const path = put('Отчёт КР/Записка.docx')
    expect(await find('Отчёт КР/Записка.docx', join(root, 'Отчёт КР'))).toMatchObject({
      absPath: path,
      kind: 'file'
    })
  })

  it('a bare name is found in its folder, unless two files bear it', async () => {
    const path = put('Отчёт КР/Записка.docx')
    expect(await find('Записка.docx')).toMatchObject({ absPath: path, kind: 'file' })
    put('Старое/Записка.docx')
    expect(await find('Записка.docx')).toMatchObject({ kind: 'missing' })
  })

  it('a path up from the folder does not become a file of that name elsewhere', async () => {
    put('Старое/Записка.docx')
    for (const up of ['../', './../', 'а/../../', '%2e%2e/', '..\\']) {
      expect(await find(`${up}Записка.docx`, join(root, 'Отчёт КР')), up).toMatchObject({
        kind: 'missing'
      })
    }
  })

  it('service folders are not searched and part of a name is not a match', async () => {
    put('.aecpilot/Записка.docx')
    put('Отчёт КР/Моя Записка.docx')
    expect(await find('Записка.docx')).toMatchObject({ kind: 'missing' })
  })

  it('a search that did not see everything answers nothing', async () => {
    put('a/Записка.docx')
    put('b/x.txt')
    expect(await findByTail(root, 'Записка.docx', 2)).toBeNull()
  })

  it('a folder, a missing full path and a refused value', async () => {
    put('Отчёт КР/a.md')
    expect(await find('Отчёт КР')).toMatchObject({ kind: 'directory' })
    expect(await find(join(root, 'нет', 'a.md'))).toMatchObject({ kind: 'missing' })
    expect(await find('https://a.b/c.docx')).toMatchObject({ ok: false })
    expect(await find('')).toMatchObject({ ok: false })
  })

  it('a network path outside the project is not touched', async () => {
    const mayTouch = vi.fn(() => false)
    expect(await findNamedFile('\\\\server\\share\\a.docx', [root], root, mayTouch)).toMatchObject({
      kind: 'unchecked'
    })
    expect(mayTouch).toHaveBeenCalledOnce()
  })
})
