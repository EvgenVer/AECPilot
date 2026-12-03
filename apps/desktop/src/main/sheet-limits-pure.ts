// How big a workbook the viewer opens (full review 2026-12-02, L10). exceljs parses the
// whole book in the main process, and an XLSX is a ZIP: a few megabytes packed can unpack
// into gigabytes and freeze or crash the app. The sizes are read from the ZIP's central
// directory before exceljs sees a byte.

/** A spreadsheet this big packed is not a sheet to read on screen. */
export const MAX_SHEET_FILE_BYTES = 50 * 1024 * 1024

/** The sum of the unpacked parts a book may have. */
export const MAX_SHEET_UNPACKED_BYTES = 400 * 1024 * 1024

const EOCD_SIGNATURE = 0x06054b50
const CENTRAL_SIGNATURE = 0x02014b50

/** Sum of the unpacked sizes the ZIP's central directory declares, null when the directory
 *  cannot be read, Infinity when it uses ZIP64 (sizes past 4 GB — never a sheet to open;
 *  review of the L10 fix: as null it passed). The declared sizes are the file's own word: a
 *  forged directory is not caught here (docs/TASKS.md, Technical debt). */
export function zipUnpackedSize(bytes: Uint8Array): number | null {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  // The end record is 22 bytes plus a comment of up to 65535 bytes, at the very end.
  const lowest = Math.max(0, bytes.byteLength - 22 - 0xffff)
  let eocd = -1
  for (let at = bytes.byteLength - 22; at >= lowest; at -= 1) {
    if (view.getUint32(at, true) === EOCD_SIGNATURE) {
      eocd = at
      break
    }
  }
  if (eocd < 0) return null
  const entries = view.getUint16(eocd + 10, true)
  const directorySize = view.getUint32(eocd + 12, true)
  const directoryAt = view.getUint32(eocd + 16, true)
  if (entries === 0xffff || directoryAt === 0xffffffff) return Number.POSITIVE_INFINITY
  if (directoryAt + directorySize > bytes.byteLength) return null

  let total = 0
  let at = directoryAt
  for (let index = 0; index < entries; index += 1) {
    if (at + 46 > bytes.byteLength || view.getUint32(at, true) !== CENTRAL_SIGNATURE) return null
    const unpacked = view.getUint32(at + 24, true)
    if (unpacked === 0xffffffff) return Number.POSITIVE_INFINITY
    total += unpacked
    const nameLength = view.getUint16(at + 28, true)
    const extraLength = view.getUint16(at + 30, true)
    const commentLength = view.getUint16(at + 32, true)
    at += 46 + nameLength + extraLength + commentLength
  }
  return total
}

/** Why the book is not opened, or null. */
export function sheetTooBig(bytes: Uint8Array): 'file' | 'unpacked' | null {
  if (bytes.byteLength > MAX_SHEET_FILE_BYTES) return 'file'
  const unpacked = zipUnpackedSize(bytes)
  // An unreadable directory is exceljs's to refuse; only a declared size past the cap is ours.
  if (unpacked !== null && unpacked > MAX_SHEET_UNPACKED_BYTES) return 'unpacked'
  return null
}
