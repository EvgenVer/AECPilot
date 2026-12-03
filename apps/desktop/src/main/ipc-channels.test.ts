// Every channel a preload calls has a handler in the main process. The cleanup of unused
// bridge members (full review 2026-12-02, L8) took the `window:open` handler along with a
// neighbour, and only an e2e run noticed: the window's «new window» answered «No handler
// registered». This reads the sources, so a missing handler fails here first.
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

const SRC = join(__dirname, '..')

function sources(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const file = join(dir, name)
    if (statSync(file).isDirectory()) return sources(file)
    return /\.tsx?$/.test(name) && !/\.test\.tsx?$/.test(name) ? [file] : []
  })
}

function channels(files: string[], pattern: RegExp): Set<string> {
  const found = new Set<string>()
  for (const file of files) {
    for (const match of readFileSync(file, 'utf8').matchAll(pattern)) found.add(match[1])
  }
  return found
}

describe('window bridge channels', () => {
  it('every channel a preload invokes or sends has a main-process handler', () => {
    const called = channels(
      sources(join(SRC, 'preload')),
      /ipcRenderer\.(?:invoke|send|sendSync)\(\s*['"]([^'"]+)['"]/g
    )
    // `ipcMain.handle(…)`, and handlers registered on an `ipc` passed in (stream-work-clock).
    const handled = channels(
      sources(join(SRC, 'main')),
      /\bipc(?:Main)?\.(?:handle|handleOnce|on|once)\(\s*['"]([^'"]+)['"]/g
    )
    expect(called.size).toBeGreaterThan(100)
    expect([...called].filter((channel) => !handled.has(channel))).toEqual([])
  })
})
