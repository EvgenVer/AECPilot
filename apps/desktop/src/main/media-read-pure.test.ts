import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import { mayReadMedia } from './media-read-pure'

let base = ''
let project = ''
let source = ''
const real = (path: string): string => {
  try {
    return realpathSync.native(path)
  } catch {
    return path
  }
}
const put = (...parts: string[]): string => {
  const file = join(...parts)
  mkdirSync(join(file, '..'), { recursive: true })
  writeFileSync(file, 'x')
  return file
}
const may = (path: string, over: { picked?: string; remote?: boolean } = {}): boolean => {
  const picked = (one: string): boolean => one === over.picked
  return mayReadMedia(path, {
    remote: over.remote ?? false,
    picked,
    own: picked,
    roots: [project, source],
    fence: [project],
    realPath: real
  })
}

beforeAll(() => {
  base = real(mkdtempSync(join(tmpdir(), 'aecpilot-media-')))
  project = join(base, 'Проект')
  source = join(base, 'Источник')
  mkdirSync(project)
  mkdirSync(source)
})
afterAll(() => rmSync(base, { recursive: true, force: true }))

describe('which files the window may read to show them (T138)', () => {
  it('files of the project and of its sources', () => {
    expect(may(put(project, 'workspace', 'Схема узла.png'))).toBe(true)
    expect(may(put(source, 'План.png'))).toBe(true)
  })

  it('nothing else on the disk, however the path is written', () => {
    const foreign = put(base, 'foreign.png')
    const beside = put(base, 'Проект-2', 'a.png')
    for (const path of [
      foreign,
      beside,
      join(project, '..', 'foreign.png'),
      `\\\\?\\${foreign}`,
      '\\\\server\\share\\a.png'
    ]) {
      expect(may(path), path).toBe(false)
    }
  })

  it('a link inside the project does not lead out of it', () => {
    const outside = join(base, 'outside')
    put(outside, 'secret.png')
    symlinkSync(outside, join(project, 'link'), 'junction')
    expect(may(join(project, 'link', 'secret.png'))).toBe(false)
  })

  it('the service folder stays closed in every spelling', () => {
    put(project, '.aecpilot', 'project.json')
    for (const name of ['.aecpilot', '.AECPILOT', 'AECPIL~1', '.aecpilot.']) {
      expect(may(join(project, name, 'project.json')), name).toBe(false)
    }
  })

  it('a picked file is readable, and with a remote core only it is', () => {
    const foreign = put(base, 'picked.png')
    const own = put(project, 'own.png')
    expect(may(foreign, { picked: foreign })).toBe(true)
    expect(may(foreign, { picked: foreign, remote: true })).toBe(true)
    expect(may(own, { remote: true })).toBe(false)
  })
})
