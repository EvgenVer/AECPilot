// Task T146: `setup.mjs --no-payload` left the staged core at the old pin, and the window and
// the probes passed on 1.0.3 while the pin named 1.1.2.
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import { staleCoreRefusal } from './hermes-env.mjs'

let dir
beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'aec-stale-core-'))
})
afterEach(() => fs.rmSync(dir, { recursive: true, force: true }))

const prepared = (content) => {
  const file = path.join(dir, 'core.prepared.json')
  fs.writeFileSync(file, content)
  return file
}

describe('staleCoreRefusal', () => {
  it('names both versions and the command when the staged core is of another pin', () => {
    const said = staleCoreRefusal(prepared('{"revision":"old1"}'), 'new2')
    expect(said).toContain('old1')
    expect(said).toContain('new2')
    expect(said).toContain('node runtime/setup.mjs')
  })

  it('lets the staged core of the pin run', () => {
    expect(staleCoreRefusal(prepared('{"revision":"new2"}'), 'new2')).toBeNull()
  })

  it('says nothing where the record is absent or unreadable', () => {
    expect(staleCoreRefusal(path.join(dir, 'none.json'), 'new2')).toBeNull()
    expect(staleCoreRefusal(prepared('{'), 'new2')).toBeNull()
    expect(staleCoreRefusal(prepared('{}'), 'new2')).toBeNull()
  })
})
