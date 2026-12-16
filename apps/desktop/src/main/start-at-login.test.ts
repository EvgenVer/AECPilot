// Task T129 (UR74): off until asked, an installed program registers itself at sign-in, a
// development or test run never does.
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const electron = vi.hoisted(() => ({
  packaged: true,
  willLaunch: true,
  setLoginItemSettings: vi.fn(),
  handlers: new Map<string, (event: unknown, value?: unknown) => unknown>()
}))

vi.mock('electron', () => ({
  app: {
    get isPackaged() {
      return electron.packaged
    },
    setLoginItemSettings: electron.setLoginItemSettings,
    getLoginItemSettings: () => ({ executableWillLaunchAtLogin: electron.willLaunch })
  },
  BrowserWindow: { getAllWindows: () => [] },
  ipcMain: {
    handle: (channel: string, handler: (event: unknown, value?: unknown) => unknown) =>
      electron.handlers.set(channel, handler)
  }
}))

import { createStartAtLogin, HIDDEN_ARG } from './start-at-login'

describe('start at login', () => {
  let dir: string
  const apply = vi.fn(async () => undefined)
  const create = (): ReturnType<typeof createStartAtLogin> =>
    createStartAtLogin({ preferencesPath: join(dir, 'start-at-login.json'), apply })
  const status = (): unknown => electron.handlers.get('start-at-login:get')!(null)

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'aec-login-'))
    electron.packaged = true
    electron.willLaunch = true
    electron.setLoginItemSettings.mockClear()
    apply.mockClear()
    vi.spyOn(process, 'platform', 'get').mockReturnValue('win32')
  })
  afterEach(() => {
    vi.restoreAllMocks()
    rmSync(dir, { force: true, recursive: true })
  })

  it('is off until the person asks, and the first-run screen does not offer it', () => {
    expect(create().isOn()).toBe(false)
    expect(status()).toMatchObject({ available: true, enabled: false, choice: 'decline' })
    expect(existsSync(join(dir, 'start-at-login.json'))).toBe(false)
  })

  it('registers the installed program without a window, and takes the entry away', async () => {
    const setting = create()
    await setting.set(true)
    expect(electron.setLoginItemSettings).toHaveBeenLastCalledWith({
      name: 'AECPilot',
      path: process.execPath,
      args: [HIDDEN_ARG],
      openAtLogin: true,
      enabled: true
    })
    expect(apply).toHaveBeenLastCalledWith(true)
    expect(create().isOn()).toBe(true)
    await setting.set(false)
    expect(electron.setLoginItemSettings).toHaveBeenLastCalledWith(
      expect.objectContaining({ openAtLogin: false })
    )
    expect(setting.isOn()).toBe(false)
  })

  it('follows the Task Manager, where the person may switch the entry off', async () => {
    const setting = create()
    await setting.set(true)
    electron.willLaunch = false
    expect(setting.isOn()).toBe(false)
    expect(status()).toMatchObject({ enabled: false })
  })

  it('a development run keeps the choice and leaves the registry alone', async () => {
    electron.packaged = false
    const setting = create()
    await setting.set(true)
    expect(electron.setLoginItemSettings).not.toHaveBeenCalled()
    expect(setting.isOn()).toBe(true)
    expect(JSON.parse(readFileSync(join(dir, 'start-at-login.json'), 'utf8'))).toEqual({
      enabled: true
    })
  })

  // The uninstaller removes the entry by the same name and arguments.
  it('matches the uninstaller', () => {
    const nsh = readFileSync(join(__dirname, '../../build/installer.nsh'), 'utf8')
    expect(nsh).toContain('CurrentVersion\\Run" "AECPilot"')
    expect(nsh).toContain(`$R1" ${HIDDEN_ARG}'`)
  })
})
