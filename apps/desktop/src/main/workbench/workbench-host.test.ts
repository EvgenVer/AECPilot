// Full review 2026-12-02 (M12). Two projects opened one right after the other: the
// service of the first must not stay open, and only the second may become current.

import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('electron', () => ({
  BrowserWindow: { getAllWindows: () => [], getFocusedWindow: () => null },
  ipcMain: { handle: () => undefined, on: () => undefined },
  dialog: { showMessageBox: async () => ({ response: 0 }) },
  app: { getPath: () => tmpdir() }
}))

import { TaskService } from './task-service'
import { currentWorkbench, openWorkbench, workbenchReady } from './workbench-host'

let a = ''
let b = ''

beforeEach(() => {
  a = mkdtempSync(path.join(tmpdir(), 'aec-wb-a-'))
  b = mkdtempSync(path.join(tmpdir(), 'aec-wb-b-'))
})

afterEach(async () => {
  await openWorkbench(null)
  vi.restoreAllMocks()
  for (const dir of [a, b]) rmSync(dir, { force: true, recursive: true })
})

describe('openWorkbench (full review M12)', () => {
  it('a second project opened while the first loads leaves only the second open', async () => {
    const opened: string[] = []
    const closed: string[] = []
    const realOpen = TaskService.open.bind(TaskService)
    vi.spyOn(TaskService, 'open').mockImplementation(async (options) => {
      const service = await realOpen(options)
      opened.push(options.vaultPath)
      const close = service.close.bind(service)
      service.close = async () => {
        closed.push(options.vaultPath)
        await close()
      }
      return service
    })

    const first = openWorkbench(a)
    const second = openWorkbench(b)
    await Promise.all([first, second])
    await workbenchReady()

    // Whatever opened besides the newest project is closed again (or never opened).
    expect(opened.filter((one) => one !== b)).toEqual(closed)
    expect(closed).not.toContain(b)
    expect(currentWorkbench()).toBe(await second)
    expect(await second).not.toBeNull()
  })
})
