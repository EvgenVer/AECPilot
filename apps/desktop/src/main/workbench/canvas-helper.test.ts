// Full review 2026-12-02 (L13): a helper whose job hung is replaced, so the next job does
// not wait out the same timeout until the app restarts.

import { EventEmitter } from 'node:events'

import { afterEach, describe, expect, it, vi } from 'vitest'

const ipcHandlers = new Map<string, (...args: unknown[]) => void>()

vi.mock('electron', () => ({
  app: { on: () => undefined },
  BrowserWindow: { getAllWindows: () => [] },
  ipcMain: {
    on: (channel: string, handler: (...args: unknown[]) => void) =>
      ipcHandlers.set(channel, handler)
  }
}))
vi.mock('./workbench-windows', () => ({ WORKBENCH_PAGE: 'workbench' }))

const { closeCanvasHelper, helperJob, registerCanvasHelper } = await import('./canvas-helper')

class FakeWindow extends EventEmitter {
  destroyed = false
  webContents = Object.assign(new EventEmitter(), {
    send: vi.fn(),
    setWindowOpenHandler: vi.fn()
  })
  isDestroyed(): boolean {
    return this.destroyed
  }
  destroy(): void {
    this.destroyed = true
    this.emit('closed')
  }
}

afterEach(() => {
  closeCanvasHelper()
  vi.useRealTimers()
})

describe('canvas helper', () => {
  it('a job that hangs replaces the window for the next job', async () => {
    vi.useFakeTimers()
    const made: FakeWindow[] = []
    registerCanvasHelper(() => {
      const win = new FakeWindow()
      made.push(win)
      queueMicrotask(() => ipcHandlers.get('canvas-helper:ready')?.({ sender: win.webContents }))
      return win as never
    })

    const first = helperJob({ kind: 'mermaid', definition: 'graph TD; a-->b' })
    const failed = expect(first).rejects.toThrow(/did not finish/)
    await vi.advanceTimersByTimeAsync(60_000)
    await failed
    expect(made[0].destroyed).toBe(true)

    void helperJob({ kind: 'mermaid', definition: 'graph TD; a-->b' }).catch(() => undefined)
    await vi.advanceTimersByTimeAsync(0)
    expect(made).toHaveLength(2)
  })
})
