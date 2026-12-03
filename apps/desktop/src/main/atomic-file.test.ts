// Full review 2026-12-02 (L5): a write cut short leaves the old file, not half of a new one.

import fs from 'node:fs'
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { isAtomicTempName, writeFileAtomicSync } from './atomic-file'

let dir = ''

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'aec-atomic-'))
})

afterEach(() => {
  vi.restoreAllMocks()
  rmSync(dir, { force: true, recursive: true })
})

describe('writeFileAtomicSync', () => {
  it('replaces the file whole and leaves no temporary file', () => {
    const file = join(dir, 'заметка.md')
    writeFileSync(file, 'старое')
    writeFileAtomicSync(file, 'новое')
    expect(readFileSync(file, 'utf-8')).toBe('новое')
    expect(readdirSync(dir)).toEqual(['заметка.md'])
  })

  it('a failed write keeps the old text and removes its temporary file', () => {
    const file = join(dir, 'config.yaml')
    writeFileSync(file, 'model: old\n')
    const real = fs.writeFileSync
    vi.spyOn(fs, 'writeFileSync').mockImplementation((target, data, options) => {
      real(target, String(data).slice(0, 3), options)
      throw Object.assign(new Error('disk full'), { code: 'ENOSPC' })
    })
    expect(() => writeFileAtomicSync(file, 'model: new\n')).toThrow(/disk full/)
    vi.restoreAllMocks()
    expect(readFileSync(file, 'utf-8')).toBe('model: old\n')
    expect(readdirSync(dir)).toEqual(['config.yaml'])
  })

  // Review of the L5 fix: a note another program holds open without delete sharing cannot
  // be renamed over, and before the fix it was written in place. A note asks for that
  // fallback; the person's text is saved rather than refused.
  it('a note held open by another program is written in place', () => {
    const file = join(dir, 'заметка.md')
    writeFileSync(file, 'старое')
    const held = (): void => {
      throw Object.assign(new Error('held'), { code: 'EPERM' })
    }
    expect(() => writeFileAtomicSync(file, 'новое', { rename: held })).toThrow(/held/)
    expect(readFileSync(file, 'utf-8')).toBe('старое')
    writeFileAtomicSync(file, 'новое', { rename: held, inPlaceWhenHeld: true })
    expect(readFileSync(file, 'utf-8')).toBe('новое')
    expect(readdirSync(dir)).toEqual(['заметка.md'])
  })
})

describe('isAtomicTempName', () => {
  it('names the temporary files this module writes, nothing else', () => {
    expect(isAtomicTempName('заметка.md.1234.a1b2c3d4e5f6.tmp')).toBe(true)
    expect(isAtomicTempName('отчёт.tmp')).toBe(false)
    expect(isAtomicTempName('заметка.md')).toBe(false)
  })
})
