// Which window of the project's tasks opens, and where (task T100, decision 0025, UR63).
//
// The board, the Gantt chart and every canvas are windows of their own, so they can stand
// on different monitors. They are pages of the same renderer build with the same preload
// bridge, but their own HTML entry (`workbench.html`), not a route of the main window:
// mounting the donor's whole shell to show a board would boot their application a second
// time per window. The view is a query flag (`?win=board`, `?win=gantt`,
// `?win=canvas&id=…`), like the donor's `?win=` windows.
//
// A window remembers its place per project and per view — per canvas for canvases — in a
// small file of the program's settings. A place on a monitor that is gone is not used.

import { createHash } from 'node:crypto'

import type { WorkbenchWindowRequest } from '../../shared/workbench'

export type { WorkbenchWindowRequest } from '../../shared/workbench'
export type WorkbenchView = WorkbenchWindowRequest['view']

export interface Bounds {
  x: number
  y: number
  width: number
  height: number
}

export const DEFAULT_SIZE: Readonly<Record<WorkbenchView, { width: number; height: number }>> = {
  board: { width: 1200, height: 800 },
  gantt: { width: 1300, height: 760 },
  canvas: { width: 1280, height: 860 }
}

const MIN_SIZE = { width: 480, height: 360 }

/** What a window asked for, checked: it comes from a renderer and goes into a URL. */
export function parseWorkbenchRequest(raw: unknown): WorkbenchWindowRequest | null {
  if (!raw || typeof raw !== 'object') return null
  const { view, id, element } = raw as Record<string, unknown>
  if (view === 'board' || view === 'gantt') return { view }
  if (view !== 'canvas' || typeof id !== 'string') return null
  const clean = id.trim()
  // A file name in one folder: letters of any language, digits, space and `_.-`, never a
  // path, never hidden.
  if (!/^[\p{L}\p{N}][\p{L}\p{N} _.()-]{0,119}$/u.test(clean)) return null
  // Task T105: an Excalidraw element id to show; anything else is dropped, not refused.
  if (typeof element === 'string' && /^[A-Za-z0-9_-]{1,64}$/.test(element)) {
    return { view, id: clean, element }
  }
  return { view, id: clean }
}

/** The query the renderer reads; the same object goes to `loadURL` and `loadFile`. */
export function workbenchQuery(request: WorkbenchWindowRequest): Record<string, string> {
  if (!request.id) return { win: request.view }
  return request.element
    ? { win: request.view, id: request.id, el: request.element }
    : { win: request.view, id: request.id }
}

/** One window per project and view (per canvas): a second click focuses it. */
export function windowKey(vaultPath: string, request: WorkbenchWindowRequest): string {
  const project = createHash('sha256').update(vaultPath.toLowerCase()).digest('hex').slice(0, 16)
  return request.id ? `${project}:${request.view}:${request.id}` : `${project}:${request.view}`
}

function inside(bounds: Bounds, area: Bounds): boolean {
  // At least a 100×60 corner of the title bar must be on the screen to grab it.
  const left = Math.max(bounds.x, area.x)
  const right = Math.min(bounds.x + bounds.width, area.x + area.width)
  const top = Math.max(bounds.y, area.y)
  return right - left >= 100 && top >= area.y && top <= area.y + area.height - 60
}

/** The saved place when it still lands on one of the screens, else only its size. */
export function restoreBounds(
  saved: unknown,
  view: WorkbenchView,
  screens: readonly Bounds[]
): Partial<Bounds> & { width: number; height: number } {
  const size = DEFAULT_SIZE[view]
  if (!saved || typeof saved !== 'object') return { ...size }
  const b = saved as Record<string, unknown>
  const numbers = [b.x, b.y, b.width, b.height].every(
    (value) => typeof value === 'number' && Number.isFinite(value)
  )
  if (!numbers) return { ...size }
  const bounds: Bounds = {
    x: Math.round(b.x as number),
    y: Math.round(b.y as number),
    width: Math.max(MIN_SIZE.width, Math.round(b.width as number)),
    height: Math.max(MIN_SIZE.height, Math.round(b.height as number))
  }
  if (screens.some((area) => inside(bounds, area))) return bounds
  return { width: bounds.width, height: bounds.height }
}

/** The settings file's content with one window's place replaced; the file holds at
 *  most `limit` places, the oldest first out. */
export function rememberBounds(
  file: unknown,
  key: string,
  bounds: Bounds,
  limit = 200
): Record<string, Bounds> {
  const places: Record<string, Bounds> =
    file && typeof file === 'object' && !Array.isArray(file)
      ? { ...(file as Record<string, Bounds>) }
      : {}
  delete places[key]
  places[key] = bounds
  const keys = Object.keys(places)
  for (const old of keys.slice(0, Math.max(0, keys.length - limit))) delete places[old]
  return places
}
