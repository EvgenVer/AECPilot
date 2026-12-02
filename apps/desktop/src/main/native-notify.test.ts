// A click on an OS notification raises the main window (task 3.28). Version 0.2 added the
// board, Gantt and canvas windows and a hidden canvas helper; the click used to raise
// whichever window Electron listed first — found 2026-12-02 by e2e 27.3.1 once another
// window existed. Electron is a stand-in.

import { beforeEach, describe, expect, it, vi } from 'vitest'

interface FakeWindow {
  name: string
  isDestroyed: () => boolean
  isMinimized: () => boolean
  restore: ReturnType<typeof vi.fn>
  show: ReturnType<typeof vi.fn>
  focus: ReturnType<typeof vi.fn>
  webContents: { send: ReturnType<typeof vi.fn> }
}

const state = vi.hoisted(() => ({
  windows: [] as unknown[],
  notifications: [] as { handlers: Record<string, (...args: unknown[]) => void> }[]
}))

vi.mock('electron', () => ({
  app: { setAppUserModelId: vi.fn() },
  BrowserWindow: { getAllWindows: () => state.windows },
  Notification: class {
    static isSupported(): boolean {
      return true
    }
    handlers: Record<string, (...args: unknown[]) => void> = {}
    constructor() {
      state.notifications.push(this)
    }
    on(event: string, handler: (...args: unknown[]) => void): this {
      this.handlers[event] = handler
      return this
    }
    show(): void {}
  }
}))

import { installNotifications, showNativeNotification } from './native-notify'

function win(name: string): FakeWindow {
  return {
    name,
    isDestroyed: () => false,
    isMinimized: () => true,
    restore: vi.fn(),
    show: vi.fn(),
    focus: vi.fn(),
    webContents: { send: vi.fn() }
  }
}

beforeEach(() => {
  state.windows = []
  state.notifications = []
})

describe('a click on a notification', () => {
  it('raises the main window, never another window of the app', () => {
    const helper = win('canvas helper')
    const main = win('main')
    state.windows = [helper, main]
    const raiseMain = vi.fn()
    installNotifications(raiseMain)

    expect(showNativeNotification({ title: 'AECPilot', body: 'готово', sessionId: 's1' })).toBe(
      true
    )
    state.notifications[0].handlers.click()

    expect(raiseMain).toHaveBeenCalledTimes(1)
    expect(helper.show).not.toHaveBeenCalled()
    expect(helper.restore).not.toHaveBeenCalled()
    for (const window of [helper, main]) {
      expect(window.webContents.send).toHaveBeenCalledWith('notification:focus-session', 's1')
    }
  })
})
