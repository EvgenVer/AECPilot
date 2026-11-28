// The agent's confirmation dialog (UR62, review T107): over the window the person sees,
// never a hidden helper; one at a time; a late «yes» is a «no». Electron is a stand-in.

import { beforeEach, describe, expect, it, vi } from 'vitest'

interface FakeWindow {
  url: string
  visible: boolean
  minimized?: boolean
  show: ReturnType<typeof vi.fn>
  focus: ReturnType<typeof vi.fn>
}

const state = vi.hoisted(() => ({
  focused: null as unknown,
  windows: [] as unknown[],
  shown: [] as { parent: unknown; message: string }[],
  answers: [] as (() => Promise<{ response: number }>)[]
}))

vi.mock('electron', () => ({
  BrowserWindow: {
    getFocusedWindow: () => state.focused,
    getAllWindows: () => state.windows
  },
  dialog: {
    showMessageBox: (...args: unknown[]) => {
      const parent = args.length > 1 ? args[0] : undefined
      const options = (args.length > 1 ? args[1] : args[0]) as { message: string }
      state.shown.push({ parent, message: options.message })
      return (state.answers.shift() ?? (() => Promise.resolve({ response: 1 })))()
    }
  }
}))

vi.mock('../i18n', () => ({ mainT: (key: string) => key }))

import { ANSWER_DEADLINE_MS, askPerson, dialogParent } from './person-dialog'

function win(url: string, visible: boolean, minimized = false): FakeWindow {
  return {
    url,
    visible,
    minimized,
    show: vi.fn(),
    focus: vi.fn()
  }
}

function asElectron(one: FakeWindow): unknown {
  return {
    isDestroyed: () => false,
    isVisible: () => one.visible,
    isMinimized: () => one.minimized ?? false,
    webContents: { getURL: () => one.url },
    show: one.show,
    focus: one.focus,
    one
  }
}

beforeEach(() => {
  state.focused = null
  state.windows = []
  state.shown = []
  state.answers = []
  vi.useRealTimers()
})

describe('the agent confirmation dialog', () => {
  it('stands over the focused window, else a visible one', () => {
    const main = asElectron(win('app://index.html', true))
    const board = asElectron(win('app://workbench.html?win=board', true))
    state.windows = [main, board]
    state.focused = board
    expect(dialogParent()).toBe(board)
    state.focused = null
    expect(dialogParent()).toBe(main)
  })

  it('with every window hidden, brings back the main one, not a helper', () => {
    const helper = win('app://workbench.html?win=helper', false)
    const quick = win('app://index.html#quick-entry', false)
    const main = win('app://index.html', false)
    state.windows = [asElectron(helper), asElectron(quick), asElectron(main)]
    const parent = dialogParent() as unknown as { one: FakeWindow }
    expect(parent.one).toBe(main)
    expect(main.show).toHaveBeenCalled()
    expect(helper.show).not.toHaveBeenCalled()
  })

  it('asks one question at a time, in order', async () => {
    state.windows = [asElectron(win('app://index.html', true))]
    let release: (value: { response: number }) => void = () => undefined
    state.answers = [
      () => new Promise((resolve) => (release = resolve)),
      () => Promise.resolve({ response: 0 })
    ]
    const first = askPerson({ message: 'one', detail: '' })
    const second = askPerson({ message: 'two', detail: '' })
    await Promise.resolve()
    await Promise.resolve()
    expect(state.shown.map((one) => one.message)).toEqual(['one'])
    release({ response: 0 })
    expect(await first).toBe(true)
    expect(await second).toBe(true)
    expect(state.shown.map((one) => one.message)).toEqual(['one', 'two'])
  })

  it('«Отклонить» and a «yes» past the deadline are both a no', async () => {
    state.windows = [asElectron(win('app://index.html', true))]
    state.answers = [() => Promise.resolve({ response: 1 })]
    expect(await askPerson({ message: 'deny', detail: '' })).toBe(false)
    const now = Date.now()
    const spy = vi.spyOn(Date, 'now')
    spy.mockReturnValueOnce(now)
    spy.mockReturnValue(now + ANSWER_DEADLINE_MS + 1)
    state.answers = [() => Promise.resolve({ response: 0 })]
    expect(await askPerson({ message: 'late', detail: '' })).toBe(false)
    spy.mockRestore()
  })
})
