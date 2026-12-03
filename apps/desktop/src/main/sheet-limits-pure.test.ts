// Full review 2026-12-02 (L10): a workbook that unpacks past the cap is refused before
// exceljs parses it in the main process.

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

describe('workbook size limits', () => {
  it('reads the unpacked sizes the ZIP declares', () => {
    expect(zipUnpackedSize(zipDeclaring([10, 20, 30]))).toBe(60)
  })

  it('refuses a book that unpacks past the cap', () => {
    const half = Math.ceil(MAX_SHEET_UNPACKED_BYTES / 2) + 1
    expect(sheetTooBig(zipDeclaring([half, half]))).toBe('unpacked')
    expect(sheetTooBig(zipDeclaring([1000]))).toBeNull()
  })

  // Review of the L10 fix: a ZIP64 marker (0xFFFFFFFF) passed as «unreadable», and exceljs
  // then unpacked whatever the book held.
  it('refuses a book whose directory uses ZIP64 sizes', () => {
    expect(sheetTooBig(zipDeclaring([0xffffffff]))).toBe('unpacked')
  })

  it('refuses a file past the packed cap without reading it', () => {
    expect(sheetTooBig(new Uint8Array(MAX_SHEET_FILE_BYTES + 1))).toBe('file')
  })

  it('leaves a file that is not a ZIP to the parser', () => {
    expect(zipUnpackedSize(new Uint8Array([1, 2, 3]))).toBeNull()
    expect(sheetTooBig(new Uint8Array([1, 2, 3]))).toBeNull()
  })

  it('reads a real workbook', async () => {
    const ExcelJS = (await import('exceljs')).default
    const book = new ExcelJS.Workbook()
    book.addWorksheet('Лист').addRow(['a', 1])
    const bytes = new Uint8Array(await book.xlsx.writeBuffer())
    const size = zipUnpackedSize(bytes)
    expect(size).toBeGreaterThan(0)
    expect(sheetTooBig(bytes)).toBeNull()
  })
})
