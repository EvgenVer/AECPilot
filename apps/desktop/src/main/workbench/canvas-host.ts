// The canvases' place in the main process (task T104, decision 0025, UR60): the windows
// read and save through here, the vault watcher's reports of `canvases/` reach every
// window as `canvas:changed`. The main process is the only writer of the files.

import { BrowserWindow, dialog, ipcMain } from 'electron'
import { constants as fsConstants, existsSync } from 'node:fs'
import { copyFile, mkdir, stat } from 'node:fs/promises'
import path from 'node:path'

import type { CanvasFile, CanvasScene } from '../../shared/workbench'
import { mainT } from '../i18n'

import { attachmentFor, copyTarget, type SourceRoot } from './attachments-pure'
import {
  canvasLinks,
  canvasOfPath,
  createCanvas,
  isCanvasName,
  listCanvases,
  readCanvas,
  readLinked,
  saveCanvas,
  staleLinks,
  withCanvasLock
} from './canvas-store'
import { vaultOfWindow } from './workbench-windows'

type Reply<T> = { ok: true; value: T } | { ok: false; error: string }

export interface CanvasHostContext {
  /** The open local project's folder, or null (none, or the «server + laptop» mode). */
  vaultPath: () => string | null
  sources: (vaultPath: string) => SourceRoot[]
}

async function reply<T>(job: () => Promise<T>): Promise<Reply<T>> {
  try {
    return { ok: true, value: await job() }
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : String(error) }
  }
}

function name(value: unknown): string {
  const text = typeof value === 'string' ? value.trim() : ''
  if (!isCanvasName(text)) throw new Error(mainT('canvas.badName'))
  return text
}

export function broadcastCanvasChange(change: { name: string | null }): void {
  for (const win of BrowserWindow.getAllWindows()) {
    if (!win.isDestroyed()) win.webContents.send('canvas:changed', change)
  }
}

/** The vault watcher's report: a canvas file or one of its images changed. Our own
 *  saves arrive here too; a window compares the version and ignores its own. */
export function canvasFilesChanged(paths: readonly string[]): void {
  const names = new Set(paths.map(canvasOfPath).filter((one): one is string => one !== null))
  for (const one of names) broadcastCanvasChange({ name: one })
  if (paths.some((rel) => rel === 'canvases' || /^canvases\/[^/]+\.excalidraw$/.test(rel))) {
    broadcastCanvasChange({ name: null })
  }
}

export function registerCanvasIpc(ctx: CanvasHostContext): void {
  const vault = (): string => {
    const value = ctx.vaultPath()
    if (!value) throw new Error(mainT('workbench.window.unavailable'))
    return value
  }

  ipcMain.handle('canvas:list', () => reply(() => listCanvases(vault())))
  ipcMain.handle('canvas:create', (_event, raw: unknown) =>
    reply(async () => {
      const created = await createCanvas(vault(), name(raw))
      broadcastCanvasChange({ name: null })
      return created
    })
  )
  ipcMain.handle('canvas:links-for-task', (_event, taskId: unknown) =>
    reply(() => canvasLinks(vault(), typeof taskId === 'string' ? taskId : ''))
  )
  ipcMain.handle('canvas:read', (_event, raw: unknown) =>
    reply(() => readCanvas(vault(), name(raw)))
  )
  ipcMain.handle(
    'canvas:save',
    (event, raw: unknown, scene: unknown, files: unknown, base: unknown) =>
      reply(async () => {
        // A canvas window saves into the project it was opened for — also the last save
        // it sends while closing on a switch of project, which must not land in the
        // newly opened one (review T107). Other windows save into the open project.
        const root = vaultOfWindow(event.sender) ?? vault()
        const canvas = name(raw)
        const saved = await withCanvasLock(root, canvas, () =>
          saveCanvas(
            root,
            canvas,
            sceneOf(scene),
            filesOf(files),
            typeof base === 'string' ? base : null
          )
        )
        // Other windows of this canvas reload; the one that saved knows the version.
        for (const win of BrowserWindow.getAllWindows()) {
          if (!win.isDestroyed() && win.webContents !== event.sender) {
            win.webContents.send('canvas:changed', { name: name(raw) })
          }
        }
        return saved
      })
  )
  ipcMain.handle('canvas:stale', (_event, scene: unknown) =>
    reply(async () => {
      const root = vault()
      return staleLinks(root, ctx.sources(root), sceneOf(scene).elements)
    })
  )
  ipcMain.handle('canvas:read-linked', (_event, source: unknown, rel: unknown) =>
    reply(async () => {
      const root = vault()
      const read = await readLinked(root, ctx.sources(root), {
        source: String(source),
        path: String(rel)
      })
      return { base64: read.bytes.toString('base64'), size: read.size, mtimeMs: read.mtimeMs }
    })
  )
  // A PDF or picture for the canvas: a file of the project or a source stays where it
  // is and is linked; one from anywhere else is copied into the project first.
  ipcMain.handle('canvas:pick-file', (event, raw: unknown) =>
    reply(async () => {
      const root = vault()
      const canvas = name(raw)
      const parent = BrowserWindow.fromWebContents(event.sender) ?? undefined
      const options: Electron.OpenDialogOptions = {
        defaultPath: root,
        properties: ['openFile'],
        filters: [{ name: 'PDF', extensions: ['pdf'] }]
      }
      const picked = parent
        ? await dialog.showOpenDialog(parent, options)
        : await dialog.showOpenDialog(options)
      const file = picked.filePaths[0]
      if (picked.canceled || !file) return null
      const info = await stat(file).catch(() => null)
      if (!info?.isFile()) throw new Error(mainT('common.notAFile'))
      const kept = attachmentFor(file, root, ctx.sources(root))
      if (kept) return kept
      const rel = copyTarget(`canvas-${canvas}`, file, (candidate) =>
        existsSync(path.join(root, ...candidate.split('/')))
      )
      const target = path.join(root, ...rel.split('/'))
      await mkdir(path.dirname(target), { recursive: true })
      await copyFile(file, target, fsConstants.COPYFILE_EXCL)
      return { source: 'project', path: rel }
    })
  )
}

function sceneOf(value: unknown): CanvasScene {
  const record = (value ?? {}) as Record<string, unknown>
  return {
    elements: Array.isArray(record.elements) ? (record.elements as CanvasScene['elements']) : [],
    appState: (record.appState ?? {}) as CanvasScene['appState']
  }
}

function filesOf(value: unknown): CanvasFile[] {
  if (!Array.isArray(value)) return []
  return value
    .filter((one): one is Record<string, unknown> => !!one && typeof one === 'object')
    .map((one) => ({
      id: String(one.id ?? ''),
      mimeType: String(one.mimeType ?? ''),
      dataURL: String(one.dataURL ?? '')
    }))
}
