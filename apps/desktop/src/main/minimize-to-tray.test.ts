// Turning the tray off must never leave the person without a window (T124, SPEC D-146).
import { EventEmitter } from 'node:events'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import type { BrowserWindow, NativeImage } from 'electron'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const state = vi.hoisted(() => ({ windows: [] as unknown[] }))

vi.mock('electron', () => ({
  app: { on: vi.fn(), quit: vi.fn() },
  BrowserWindow: { getAllWindows: () => state.windows },
  ipcMain: { handle: vi.fn() },
  Menu: { buildFromTemplate: vi.fn() },
  nativeImage: {},
  Tray: class {
    isDestroyed = () => false
    destroy = vi.fn()
    on = vi.fn()
    setContextMenu = vi.fn()
    setToolTip = vi.fn()
  }
}))
vi.mock('./i18n', () => ({ mainT: (key: string) => key, onUiLanguageChange: vi.fn() }))

import { createMinimizeToTray } from './minimize-to-tray'

class FakeWindow extends EventEmitter {
  visible = true
  minimized = false
  webContents = { send: vi.fn() }
  isDestroyed = (): boolean => false
  isVisible = (): boolean => this.visible
  isMinimized = (): boolean => this.minimized
  setSkipTaskbar = vi.fn()
  hide(): void {
    this.visible = false
  }
  restore(): void {
    this.minimized = false
    this.visible = true
  }
  showInactive(): void {
    this.visible = true
  }
  minimize(): void {
    this.minimized = true
    this.emit('minimize')
  }
}

const icon = { isEmpty: () => false, resize: () => icon } as unknown as NativeImage

describe('minimize to tray', () => {
  let dir: string
  let win: FakeWindow
  const restoreMainWindow = vi.fn(() => win.restore())

  const create = (): ReturnType<typeof createMinimizeToTray> =>
    createMinimizeToTray({
      preferencesPath: join(dir, 'tray.json'),
      getIcon: async () => icon,
      restoreMainWindow,
      stopBackground: vi.fn(),
      log: vi.fn()
    })

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'aec-tray-'))
    win = new FakeWindow()
    state.windows = [win]
    restoreMainWindow.mockClear()
  })
  afterEach(() => rmSync(dir, { force: true, recursive: true }))

  const turn = async (
    tray: ReturnType<typeof createMinimizeToTray>,
    on: boolean
  ): Promise<void> => {
    const { ipcMain } = await import('electron')
    const calls = vi.mocked(ipcMain.handle).mock.calls
    const handler = calls.filter(([channel]) => channel === 'minimize-to-tray:set').at(-1)![1]
    await handler({} as never, on)
    void tray
  }

  it('brings a hidden window back when it is turned off', async () => {
    const tray = create()
    tray.registerWindow(win as unknown as BrowserWindow)
    await turn(tray, true)
    win.minimize()
    expect(win.visible).toBe(false)
    await turn(tray, false)
    expect(win.visible).toBe(true)
    expect(restoreMainWindow).not.toHaveBeenCalled()
  })

  it('brings it back even when a late "show" event took it off the list', async () => {
    const tray = create()
    tray.registerWindow(win as unknown as BrowserWindow)
    await turn(tray, true)
    win.minimize()
    win.emit('show')
    await turn(tray, false)
    expect(win.visible).toBe(true)
  })

  it('opens nothing at startup, before the first window', async () => {
    state.windows = []
    await create().start(false)
    expect(restoreMainWindow).not.toHaveBeenCalled()
  })

  // Task T129 (UR74, decision 0030).
  describe('«start with Windows»', () => {
    const close = (): boolean => {
      const event = { prevented: false, preventDefault: () => void (event.prevented = true) }
      win.emit('close', event)
      return event.prevented
    }
    const register = (tray: ReturnType<typeof createMinimizeToTray>): void =>
      tray.registerWindow(win as unknown as BrowserWindow, { closeToTray: true })

    it('closing the window hides it, minimizing stays ordinary', async () => {
      const tray = create()
      expect(await tray.start(true)).toEqual({ enabled: false, available: true })
      register(tray)
      win.minimize()
      expect(win.visible).toBe(true)
      expect(close()).toBe(true)
      expect(win.visible).toBe(false)
    })

    it('switched off, it gives the window back and closing closes again', async () => {
      const tray = create()
      await tray.start(true)
      register(tray)
      close()
      expect(await tray.setBackground(false)).toEqual({ enabled: false, available: false })
      expect(win.visible).toBe(true)
      expect(close()).toBe(false)
    })

    it('a window closed into the background stays there when only the tray row is switched off', async () => {
      const tray = create()
      await tray.start(true)
      register(tray)
      await turn(tray, true)
      close()
      await turn(tray, false)
      expect(win.visible).toBe(false)
    })

    it('«Quit» really closes the window', async () => {
      const tray = create()
      await tray.start(true)
      register(tray)
      tray.beginQuit()
      expect(close()).toBe(false)
    })
  })
})
