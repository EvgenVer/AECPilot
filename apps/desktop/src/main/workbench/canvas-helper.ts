// A hidden canvas window for the agent's canvas tools (task T106, decision 0025, UR62).
//
// Excalidraw runs only in a browser: turning the agent's shapes into Excalidraw
// elements, a Mermaid diagram into a drawing, and a canvas into a picture for a model
// with vision all need its code. The main process keeps one hidden window of the
// workbench page (`?win=helper`) for that, made on first use, and hands it jobs over
// IPC. It shows nothing and holds nothing: every job carries its own data.

import { app, BrowserWindow, ipcMain } from 'electron'
import { randomUUID } from 'node:crypto'

import type { WindowPlan } from '../windows-pure'

import { WORKBENCH_PAGE } from './workbench-windows'

export type HelperJob =
  | { kind: 'convert'; skeletons: unknown[]; anchor?: unknown }
  | { kind: 'mermaid'; definition: string; anchor?: unknown }
  | { kind: 'render'; elements: unknown[]; files: unknown[] }

/** A job longer than this has hung (a Mermaid parse that never ends, a dead window). */
const JOB_TIMEOUT_MS = 60_000

let create: ((plan: WindowPlan) => BrowserWindow) | null = null
let helper: BrowserWindow | null = null
let ready: Promise<BrowserWindow> | null = null
let markReady: (() => void) | null = null
const pending = new Map<
  string,
  { resolve: (value: unknown) => void; reject: (error: Error) => void; timer: NodeJS.Timeout }
>()

export function registerCanvasHelper(factory: (plan: WindowPlan) => BrowserWindow): void {
  create = factory
  // A hidden window would keep the program running after its last real window closed:
  // when only the helper is left, it goes too, and the program quits as before.
  app.on('browser-window-created', (_event, win) => {
    win.on('closed', () => {
      const others = BrowserWindow.getAllWindows().filter(
        (one) => one !== helper && one !== win && !one.isDestroyed()
      )
      if (others.length === 0) closeCanvasHelper()
    })
  })
  ipcMain.on('canvas-helper:ready', (event) => {
    if (helper && event.sender === helper.webContents) markReady?.()
  })
  ipcMain.on('canvas-helper:done', (event, token: unknown, result: unknown, error: unknown) => {
    // Only the helper answers jobs; another window sending this is ignored.
    if (!helper || event.sender !== helper.webContents || typeof token !== 'string') return
    const job = pending.get(token)
    if (!job) return
    pending.delete(token)
    clearTimeout(job.timer)
    if (typeof error === 'string' && error) job.reject(new Error(error))
    else job.resolve(result)
  })
}

function helperWindow(): Promise<BrowserWindow> {
  if (helper && !helper.isDestroyed() && ready) return ready
  if (!create) return Promise.reject(new Error('the canvas helper is not registered'))
  const win = create({ query: { win: 'helper' }, hash: '', page: WORKBENCH_PAGE, hidden: true })
  // It stays on its own page: the preload gives the full API to any other address.
  win.webContents.on('will-navigate', (event) => event.preventDefault())
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  helper = win
  ready = new Promise<BrowserWindow>((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(new Error('the canvas helper did not start'))
      // A slow start is not a broken helper for the rest of the run: the next job
      // makes a new window (review T107).
      if (helper === win) closeCanvasHelper()
    }, 30_000)
    markReady = () => {
      clearTimeout(timer)
      resolve(win)
    }
  })
  win.on('closed', () => {
    if (helper === win) {
      helper = null
      ready = null
    }
    for (const [token, job] of pending) {
      clearTimeout(job.timer)
      job.reject(new Error('the canvas helper closed'))
      pending.delete(token)
    }
  })
  return ready
}

export async function helperJob<T>(job: HelperJob): Promise<T> {
  const win = await helperWindow()
  const token = randomUUID()
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => {
      pending.delete(token)
      reject(new Error(`the canvas helper did not finish ${job.kind}`))
      // Full review 2026-12-02 (L13): a hung helper is replaced, not kept — otherwise
      // every later job waited out the same timeout until the app restarted.
      if (helper === win) closeCanvasHelper()
    }, JOB_TIMEOUT_MS)
    pending.set(token, { resolve: resolve as (value: unknown) => void, reject, timer })
    win.webContents.send('canvas-helper:job', token, job)
  })
}

export function closeCanvasHelper(): void {
  if (helper && !helper.isDestroyed()) helper.destroy()
  helper = null
  ready = null
}
