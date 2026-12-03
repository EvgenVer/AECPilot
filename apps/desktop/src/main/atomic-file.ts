// Write a file whole or not at all (full review 2026-12-02, L5). A note, the core's
// `config.yaml` or the list the uninstaller reads, written in place, was left empty or
// cut short by a crash, a power cut or a full disk in the middle of the write.
//
// The text goes to a temporary file next to the target and is renamed over it: a reader
// sees the old file or the new one, never half of either. Write to the real path of a
// link, not to the link: the rename would replace the link with a file.

import { randomBytes } from 'node:crypto'
import fs from 'node:fs'

/** Codes Windows gives a rename over a file an antivirus or the search indexer holds open
 *  for a moment. The callers are synchronous, so the pause is synchronous too. */
const TRANSIENT_RENAME = new Set(['EPERM', 'EBUSY', 'EACCES'])
const RENAME_DELAYS_MS = [20, 50, 100, 200]

export function renameWithRetry(
  from: string,
  to: string,
  rename: (from: string, to: string) => void = fs.renameSync
): void {
  for (let attempt = 0; ; attempt += 1) {
    try {
      rename(from, to)
      return
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code ?? ''
      if (!TRANSIENT_RENAME.has(code) || attempt >= RENAME_DELAYS_MS.length) throw error
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, RENAME_DELAYS_MS[attempt])
    }
  }
}

/** `data` into `file` through a temporary file and a rename. `mode` applies where the OS
 *  honours it (owner-only for private files). */
export function writeFileAtomicSync(
  file: string,
  data: string | Uint8Array,
  options: { mode?: number } = {}
): void {
  const temp = `${file}.${process.pid}.${randomBytes(6).toString('hex')}.tmp`
  try {
    if (typeof data === 'string') {
      fs.writeFileSync(temp, data, { encoding: 'utf8', mode: options.mode })
    } else {
      fs.writeFileSync(temp, data, { mode: options.mode })
    }
    renameWithRetry(temp, file)
  } catch (error) {
    fs.rmSync(temp, { force: true })
    throw error
  }
}
