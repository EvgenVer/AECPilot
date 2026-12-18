// «Запускать вместе с Windows» (task T129, UR74, decision 0030). Windows starts the installed
// program at sign-in with `--hidden`: no window, only the tray icon. Scheduled work and bots
// live in the main process and its core, so nothing else is started.
//
// The setting is a file of ours; the sign-in entry (`HKCU\…\Run`) follows it. A development or
// test run never touches the registry: its entry would start `electron.exe` on this computer.
// The window speaks the donor's own contract (`GatewayServiceStatus`): its row in «Система»
// and «Шлюз» needs only this channel.

import { app, BrowserWindow, ipcMain } from 'electron'
import { mkdirSync, readFileSync, rmSync } from 'node:fs'
import { dirname } from 'node:path'

import type { StartAtLoginStatus } from '../shared/ipc'
import { writeFileAtomicSync } from './atomic-file'

/** The sign-in entry starts the program with this: no window. */
export const HIDDEN_ARG = '--hidden'

/** The entry's name; the uninstaller removes it by the same one (`build/installer.nsh`). */
const ENTRY = { name: 'AECPilot', args: [HIDDEN_ARG] }

/** The server has a logon task of its own: the entry of the window's mode goes with that mode. */
export function forgetStartAtLogin(preferencesPath: string): void {
  if (process.platform === 'win32' && app.isPackaged) {
    app.setLoginItemSettings({ ...ENTRY, path: process.execPath, openAtLogin: false })
  }
  rmSync(preferencesPath, { force: true })
}

export function createStartAtLogin(options: {
  preferencesPath: string
  /** The tray and the closing of the window follow the setting. */
  apply: (on: boolean) => Promise<unknown>
}) {
  const entry = (): Electron.Settings => ({ ...ENTRY, path: process.execPath })
  const registers = process.platform === 'win32' && app.isPackaged

  const saved = (): boolean => {
    try {
      const value = JSON.parse(readFileSync(options.preferencesPath, 'utf8')) as {
        enabled?: unknown
      }
      return value.enabled === true
    } catch {
      return false
    }
  }

  /** On, unless the person switched the entry off in the Task Manager. */
  const isOn = (): boolean =>
    saved() && (!registers || app.getLoginItemSettings(entry()).executableWillLaunchAtLogin)

  const status = (): StartAtLoginStatus => {
    const enabled = isOn()
    return {
      available: process.platform === 'win32',
      backend: 'windows',
      installed: enabled,
      enabled,
      // Never `null`: the donor's first-run screen offers it switched on, and ours is off
      // until the person asks (UR74).
      choice: enabled ? 'install' : 'decline',
      managed: false,
      reason: process.platform === 'win32' ? null : 'unsupported'
    }
  }

  const set = async (on: boolean): Promise<StartAtLoginStatus> => {
    if (registers) app.setLoginItemSettings({ ...entry(), openAtLogin: on, enabled: on })
    mkdirSync(dirname(options.preferencesPath), { recursive: true })
    writeFileAtomicSync(options.preferencesPath, JSON.stringify({ enabled: on }))
    await options.apply(on)
    const now = status()
    for (const win of BrowserWindow.getAllWindows()) {
      if (!win.isDestroyed()) win.webContents.send('start-at-login:changed', now)
    }
    return now
  }

  ipcMain.handle('start-at-login:get', status)
  ipcMain.handle('start-at-login:set', (_event, on: unknown) => set(on === true))

  return { isOn, set }
}
