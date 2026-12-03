// How big a workbook the viewer opens (full review 2026-12-02, L10). exceljs parses the
// whole book in the main process, and an XLSX is a ZIP: a few megabytes packed can unpack
// into gigabytes and freeze or crash the app. The sizes the ZIP's central directory
// declares are checked first; then every part is inflated with a cap on its output, so a
// directory that lies about the sizes does not get past either (review of the L10 fix).

import { promisify } from 'node:util'
import { inflateRaw } from 'node:zlib'

const inflateRawAsync = promisify(inflateRaw)

/** A spreadsheet this big packed is not a sheet to read on screen. */
export const MAX_SHEET_FILE_BYTES = 50 * 1024 * 1024

/** The sum of the unpacked parts a book may have. */
export const MAX_SHEET_UNPACKED_BYTES = 400 * 1024 * 1024

const EOCD_SIGNATURE = 0x06054b50
const CENTRAL_SIGNATURE = 0x02014b50
const LOCAL_SIGNATURE = 0x04034b50
const STORED = 0
const DEFLATED = 8

/** Sum of the unpacked sizes the ZIP's central directory declares, null when the directory
 *  cannot be read, Infinity when it uses ZIP64 (sizes past 4 GB — never a sheet to open;
 *  review of the L10 fix: as null it passed). The declared sizes are the file's own word:
 *  `inflatesPast` measures what the parts really unpack to. */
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

/** The parts the central directory lists, as exceljs's ZIP reader finds them: the method,
 *  the packed size and where the packed data starts. Null when the directory cannot be read. */
function zipParts(bytes: Uint8Array): { method: number; packed: number; dataAt: number }[] | null {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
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
  let at = view.getUint32(eocd + 16, true)
  const parts: { method: number; packed: number; dataAt: number }[] = []
  for (let index = 0; index < entries; index += 1) {
    if (at + 46 > bytes.byteLength || view.getUint32(at, true) !== CENTRAL_SIGNATURE) return null
    const method = view.getUint16(at + 10, true)
    const packed = view.getUint32(at + 20, true)
    const localAt = view.getUint32(at + 42, true)
    if (localAt + 30 > bytes.byteLength || view.getUint32(localAt, true) !== LOCAL_SIGNATURE) {
      return null
    }
    const dataAt =
      localAt + 30 + view.getUint16(localAt + 26, true) + view.getUint16(localAt + 28, true)
    parts.push({ dataAt, method, packed })
    at +=
      46 +
      view.getUint16(at + 28, true) +
      view.getUint16(at + 30, true) +
      view.getUint16(at + 32, true)
  }
  return parts
}

/** True when the parts really inflate to more than `cap` bytes together. Each part is
 *  inflated with its output capped at what is left of `cap`, so a forged directory costs at
 *  most `cap` bytes of memory here, once. A part that does not inflate is exceljs's to refuse. */
export async function inflatesPast(bytes: Uint8Array, cap: number): Promise<boolean> {
  const parts = zipParts(bytes)
  if (!parts) return false
  let total = 0
  for (const part of parts) {
    const packed = bytes.subarray(
      part.dataAt,
      Math.min(bytes.byteLength, part.dataAt + part.packed)
    )
    if (part.method === STORED) {
      total += packed.byteLength
    } else if (part.method === DEFLATED) {
      try {
        total += (await inflateRawAsync(packed, { maxOutputLength: cap - total + 1 })).byteLength
      } catch (cause: unknown) {
        if ((cause as { code?: string }).code === 'ERR_BUFFER_TOO_LARGE') return true
        if (cause instanceof RangeError) return true
        continue
      }
    }
    if (total > cap) return true
  }
  return false
}

/** Why the book is not opened, or null. */
export async function sheetTooBig(
  bytes: Uint8Array,
  unpackedCap: number = MAX_SHEET_UNPACKED_BYTES
): Promise<'file' | 'unpacked' | null> {
  if (bytes.byteLength > MAX_SHEET_FILE_BYTES) return 'file'
  const unpacked = zipUnpackedSize(bytes)
  // An unreadable directory is exceljs's to refuse; only a size past the cap is ours.
  if (unpacked !== null && unpacked > unpackedCap) return 'unpacked'
  if (unpacked !== null && (await inflatesPast(bytes, unpackedCap))) return 'unpacked'
  return null
}
