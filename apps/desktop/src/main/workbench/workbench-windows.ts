// The project's board, Gantt and canvas windows (task T100, decision 0025, UR63).
//
// Rules in `workbench-windows-pure.ts`; here the Electron side: one window per project
// and view (a second «open» focuses it), the place on screen kept in the program's
// settings (`workbench-windows.json` in userData — never in the project), and every
// window of a project closed when another project opens: a window shows only its own
// project. In the «server + laptop» mode nothing opens (the task service is not running
// there; the main window explains why).

import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

import { app, BrowserWindow, ipcMain, screen } from 'electron'

import { mainT } from '../i18n'
import type { WorkbenchTheme } from '../../shared/workbench'
import type { WindowPlan } from '../windows-pure'

import { currentWorkbench, workbenchReady } from './workbench-host'
import {
  parseWorkbenchRequest,
  rememberBounds,
  restoreBounds,
  windowKey,
  workbenchQuery,
  type WorkbenchWindowRequest
} from './workbench-windows-pure'

export const WORKBENCH_PAGE = 'workbench.html'

type CreateWindow = (plan: WindowPlan) => BrowserWindow

const open = new Map<string, BrowserWindow>()
/** The project folder each workbench window was opened for (review T107): a save a
 *  window sends while it closes on a switch of project must not land in the new one. */
const windowVaults = new WeakMap<Electron.WebContents, string>()

/** The project a workbench window belongs to; undefined for any other window. */
export function vaultOfWindow(sender: Electron.WebContents): string | undefined {
  return windowVaults.get(sender)
}
let lastTheme: WorkbenchTheme | null = null

/** A theme from a renderer, cut to strings of a sane size. */
function cleanTheme(raw: unknown): WorkbenchTheme | null {
  if (!raw || typeof raw !== 'object') return null
  const { className, style, dataset } = raw as Record<string, unknown>
  if (typeof className !== 'string' || typeof style !== 'string') return null
  if (className.length > 2000 || style.length > 100_000) return null
  const data: Record<string, string> = {}
  if (dataset && typeof dataset === 'object') {
    for (const [key, value] of Object.entries(dataset as Record<string, unknown>)) {
      if (
        /^[a-zA-Z][a-zA-Z0-9]{0,40}$/.test(key) &&
        typeof value === 'string' &&
        value.length < 200
      )
        data[key] = value
    }
  }
  return { className, style, dataset: data }
}

function boundsFile(): string {
  return join(app.getPath('userData'), 'workbench-windows.json')
}

function readPlaces(): unknown {
  try {
    return JSON.parse(readFileSync(boundsFile(), 'utf8')) as unknown
  } catch {
    return {}
  }
}

function savePlace(key: string, win: BrowserWindow): void {
  if (win.isDestroyed() || win.isMinimized() || win.isFullScreen()) return
  try {
    const next = rememberBounds(readPlaces(), key, win.getNormalBounds())
    writeFileSync(boundsFile(), JSON.stringify(next), 'utf8')
  } catch (error) {
    console.warn('[workbench] could not keep the window place:', error)
  }
}

function title(request: WorkbenchWindowRequest): string {
  if (request.view === 'board') return mainT('workbench.window.board')
  if (request.view === 'gantt') return mainT('workbench.window.gantt')
  return mainT('workbench.window.canvas', request.id ?? '')
}

/** Opens (or focuses) a workbench window of the open project. */
export function openWorkbenchWindow(
  raw: unknown,
  vaultPath: string | null,
  create: CreateWindow
): { ok: true } | { ok: false; error: string } {
  const request = parseWorkbenchRequest(raw)
  if (!request) return { ok: false, error: mainT('workbench.window.badRequest') }
  if (!vaultPath || !currentWorkbench()) {
    return { ok: false, error: mainT('workbench.window.unavailable') }
  }
  const key = windowKey(vaultPath, request)
  const existing = open.get(key)
  if (existing && !existing.isDestroyed()) {
    if (existing.isMinimized()) existing.restore()
    existing.focus()
    // Task T105: «на холстах» in a card shows the object in the canvas already open.
    if (request.element) existing.webContents.send('canvas:focus', { element: request.element })
    return { ok: true }
  }
  const win = create({ query: workbenchQuery(request), hash: '', page: WORKBENCH_PAGE })
  const place = restoreBounds(
    (readPlaces() as Record<string, unknown>)[key],
    request.view,
    screen.getAllDisplays().map((display) => display.workArea)
  )
  win.setBounds(place)
  if (place.x === undefined) win.center()
  win.setTitle(title(request))
  open.set(key, win)
  windowVaults.set(win.webContents, vaultPath)
  let timer: NodeJS.Timeout | undefined
  const later = (): void => {
    clearTimeout(timer)
    timer = setTimeout(() => savePlace(key, win), 400)
  }
  win.on('move', later)
  win.on('resize', later)
  win.on('close', () => {
    clearTimeout(timer)
    savePlace(key, win)
  })
  win.on('closed', () => {
    if (open.get(key) === win) open.delete(key)
  })
  return { ok: true }
}

/** Closes every workbench window — on a switch of project. */
export function closeWorkbenchWindows(): void {
  for (const win of open.values()) if (!win.isDestroyed()) win.close()
  open.clear()
}

export function registerWorkbenchWindowIpc(
  vaultPath: () => string | null,
  create: CreateWindow
): void {
  ipcMain.handle('workbench:open-window', async (_event, request: unknown) => {
    await workbenchReady()
    return openWorkbenchWindow(request, vaultPath(), create)
  })
  // The main window's theme, re-published on every change; workbench windows paint with it.
  ipcMain.on('workbench:theme', (event, theme: unknown) => {
    const clean = cleanTheme(theme)
    if (!clean) return
    lastTheme = clean
    for (const win of open.values()) {
      if (!win.isDestroyed() && win.webContents !== event.sender) {
        win.webContents.send('workbench:theme', clean)
      }
    }
  })
  ipcMain.handle('workbench:theme-get', () => lastTheme)
  ipcMain.handle('workbench:available', async () => {
    const ready = (await workbenchReady()) !== null
    return { available: ready, reason: ready ? '' : mainT('workbench.window.unavailable') }
  })
}
