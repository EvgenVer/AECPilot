// Full review 2026-12-02 (L10): a workbook that unpacks past the cap is refused before
// exceljs parses it in the main process.

import { deflateRawSync } from 'node:zlib'

import { describe, expect, it } from 'vitest'

import {
  MAX_SHEET_FILE_BYTES,
  MAX_SHEET_UNPACKED_BYTES,
  sheetTooBig,
  zipUnpackedSize
} from './sheet-limits-pure'

/** A ZIP of central-directory records only, each declaring `unpacked` bytes. */
function zipDeclaring(unpacked: number[]): Uint8Array {
  const name = 'x'
  const central = unpacked.map((size) => {
    const record = new DataView(new ArrayBuffer(46 + name.length))
    record.setUint32(0, 0x02014b50, true)
    record.setUint32(24, size, true)
    record.setUint16(28, name.length, true)
    new Uint8Array(record.buffer).set([name.charCodeAt(0)], 46)
    return new Uint8Array(record.buffer)
  })
  const directorySize = central.reduce((sum, part) => sum + part.byteLength, 0)
  const end = new DataView(new ArrayBuffer(22))
  end.setUint32(0, 0x06054b50, true)
  end.setUint16(8, unpacked.length, true)
  end.setUint16(10, unpacked.length, true)
  end.setUint32(12, directorySize, true)
  end.setUint32(16, 0, true)
  const out = new Uint8Array(directorySize + 22)
  let at = 0
  for (const part of central) {
    out.set(part, at)
    at += part.byteLength
  }
  out.set(new Uint8Array(end.buffer), at)
  return out
}

/** A real ZIP whose one entry is `content` deflated, while its central directory declares
 *  `declared` unpacked bytes (the forged directory of the review of the L10 fix). */
function zipLying(content: Uint8Array, declared: number): Uint8Array {
  const name = 'x'
  const packed = deflateRawSync(content)
  const local = new DataView(new ArrayBuffer(30 + name.length))
  local.setUint32(0, 0x04034b50, true)
  local.setUint16(8, 8, true)
  local.setUint32(18, packed.byteLength, true)
  local.setUint32(22, declared, true)
  local.setUint16(26, name.length, true)
  new Uint8Array(local.buffer).set([name.charCodeAt(0)], 30)
  const central = new DataView(new ArrayBuffer(46 + name.length))
  central.setUint32(0, 0x02014b50, true)
  central.setUint16(10, 8, true)
  central.setUint32(20, packed.byteLength, true)
  central.setUint32(24, declared, true)
  central.setUint16(28, name.length, true)
  central.setUint32(42, 0, true)
  new Uint8Array(central.buffer).set([name.charCodeAt(0)], 46)
  const directoryAt = local.byteLength + packed.byteLength
  const end = new DataView(new ArrayBuffer(22))
  end.setUint32(0, 0x06054b50, true)
  end.setUint16(8, 1, true)
  end.setUint16(10, 1, true)
  end.setUint32(12, central.byteLength, true)
  end.setUint32(16, directoryAt, true)
  const parts = [local.buffer, packed, central.buffer, end.buffer].map((part) =>
    part instanceof Uint8Array ? part : new Uint8Array(part)
  )
  const out = new Uint8Array(parts.reduce((sum, part) => sum + part.byteLength, 0))
  let at = 0
  for (const part of parts) {
    out.set(part, at)
    at += part.byteLength
  }
  return out
}

describe('workbook size limits', () => {
  it('reads the unpacked sizes the ZIP declares', () => {
    expect(zipUnpackedSize(zipDeclaring([10, 20, 30]))).toBe(60)
  })

  it('refuses a book that declares more than the cap', async () => {
    const half = Math.ceil(MAX_SHEET_UNPACKED_BYTES / 2) + 1
    expect(await sheetTooBig(zipDeclaring([half, half]))).toBe('unpacked')
  })

  // Review of the L10 fix: the declared sizes are the file's own word. A directory that
  // declares 10 bytes for a part that inflates to 2 MB passed, and exceljs unpacked it all.
  it('refuses a book whose parts inflate past the cap whatever the directory says', async () => {
    const book = zipLying(new Uint8Array(2 * 1024 * 1024), 10)
    expect(zipUnpackedSize(book)).toBe(10)
    expect(await sheetTooBig(book, 1024 * 1024)).toBe('unpacked')
    expect(await sheetTooBig(zipLying(new Uint8Array(512 * 1024), 10), 1024 * 1024)).toBeNull()
  })

  // Review of the L10 fix: a ZIP64 marker (0xFFFFFFFF) passed as «unreadable», and exceljs
  // then unpacked whatever the book held.
  it('refuses a book whose directory uses ZIP64 sizes', async () => {
    expect(await sheetTooBig(zipDeclaring([0xffffffff]))).toBe('unpacked')
  })

  it('refuses a file past the packed cap without reading it', async () => {
    expect(await sheetTooBig(new Uint8Array(MAX_SHEET_FILE_BYTES + 1))).toBe('file')
  })

  it('leaves a file that is not a ZIP to the parser', async () => {
    expect(zipUnpackedSize(new Uint8Array([1, 2, 3]))).toBeNull()
    expect(await sheetTooBig(new Uint8Array([1, 2, 3]))).toBeNull()
  })

  it('reads a real workbook', async () => {
    const ExcelJS = (await import('exceljs')).default
    const book = new ExcelJS.Workbook()
    book.addWorksheet('Лист').addRow(['a', 1])
    const bytes = new Uint8Array(await book.xlsx.writeBuffer())
    const size = zipUnpackedSize(bytes)
    expect(size).toBeGreaterThan(0)
    expect(await sheetTooBig(bytes)).toBeNull()
  })
})
