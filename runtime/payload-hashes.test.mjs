// Task T122: core 1.0 packs some site-packages on Windows into `<package>.hpkg` zip archives,
// with their `.dist-info` inside. The payload version record must still see them.
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { deflateRawSync } from 'node:zlib'

import { afterEach, describe, expect, it } from 'vitest'

import { zipMemberNames } from './payload/payload-hashes.mjs'

/** A minimal stored (uncompressed) zip with the given member names, as their packer writes. */
function storedZip(names) {
  const locals = []
  const central = []
  let offset = 0
  for (const name of names) {
    const nameBytes = Buffer.from(name, 'utf-8')
    const local = Buffer.alloc(30)
    local.writeUInt32LE(0x04034b50, 0)
    local.writeUInt16LE(nameBytes.length, 26)
    locals.push(local, nameBytes)
    const entry = Buffer.alloc(46)
    entry.writeUInt32LE(0x02014b50, 0)
    entry.writeUInt16LE(nameBytes.length, 28)
    entry.writeUInt32LE(offset, 42)
    central.push(entry, nameBytes)
    offset += local.length + nameBytes.length
  }
  const directory = Buffer.concat(central)
  const end = Buffer.alloc(22)
  end.writeUInt32LE(0x06054b50, 0)
  end.writeUInt16LE(names.length, 8)
  end.writeUInt16LE(names.length, 10)
  end.writeUInt32LE(directory.length, 12)
  end.writeUInt32LE(offset, 16)
  return Buffer.concat([...locals, directory, end])
}

const made = []
afterEach(() => {
  for (const dir of made.splice(0)) fs.rmSync(dir, { recursive: true, force: true })
})

describe('zipMemberNames', () => {
  it('reads member names from the central directory', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'aec-hpkg-test-'))
    made.push(dir)
    const file = path.join(dir, 'openai.hpkg')
    const names = [
      'openai/__init__.py',
      'openai-2.54.0.dist-info/METADATA',
      'openai-2.54.0.dist-info/RECORD'
    ]
    fs.writeFileSync(file, storedZip(names))
    expect(zipMemberNames(file)).toEqual(names)
  })

  it('refuses a file that is not a zip', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'aec-hpkg-test-'))
    made.push(dir)
    const file = path.join(dir, 'broken.hpkg')
    fs.writeFileSync(file, deflateRawSync(Buffer.from('not a zip archive at all')))
    expect(() => zipMemberNames(file)).toThrow(/not a zip archive/)
  })
})
