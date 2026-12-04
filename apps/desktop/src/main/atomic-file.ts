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

/** `renameWithRetry` for the asynchronous writers: the board's tasks, its journal and the
 *  canvases (release check of 0.2.0, 2026-12-03). */
export async function renameWithRetryAsync(
  from: string,
  to: string,
  rename: (from: string, to: string) => Promise<void> = fs.promises.rename
): Promise<void> {
  for (let attempt = 0; ; attempt += 1) {
    try {
      await rename(from, to)
      return
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code ?? ''
      if (!TRANSIENT_RENAME.has(code) || attempt >= RENAME_DELAYS_MS.length) throw error
      await new Promise((resolve) => setTimeout(resolve, RENAME_DELAYS_MS[attempt]))
    }
  }
}

/** The temporary file name `writeFileAtomicSync` uses: `<file>.<pid>.<12 hex>.tmp`. The
 *  project folder's watcher leaves these out (review of the L5 fix). */
const TEMP_NAME = /\.\d+\.[0-9a-f]{12}\.tmp$/

export function isAtomicTempName(name: string): boolean {
  return TEMP_NAME.test(name)
}

/** `data` into `file` through a temporary file and a rename. `mode` applies where the OS
 *  honours it (owner-only for private files). `inPlaceWhenHeld`: when the rename still fails
 *  because another program holds the file open without delete sharing (Word, an editor),
 *  write it in place as before L5 — for a person's note, saved beats whole. `rename` is for
 *  tests. */
export function writeFileAtomicSync(
  file: string,
  data: string | Uint8Array,
  options: {
    mode?: number
    inPlaceWhenHeld?: boolean
    rename?: (from: string, to: string) => void
  } = {}
): void {
  const temp = `${file}.${process.pid}.${randomBytes(6).toString('hex')}.tmp`
  const write = (target: string): void => {
    if (typeof data === 'string') {
      fs.writeFileSync(target, data, { encoding: 'utf8', mode: options.mode })
    } else {
      fs.writeFileSync(target, data, { mode: options.mode })
    }
  }
  try {
    write(temp)
    renameWithRetry(temp, file, options.rename)
  } catch (error) {
    fs.rmSync(temp, { force: true })
    const code = (error as NodeJS.ErrnoException).code ?? ''
    if (options.inPlaceWhenHeld && TRANSIENT_RENAME.has(code)) {
      write(file)
      return
    }
    throw error
  }
}
