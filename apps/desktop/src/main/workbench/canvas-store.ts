// The project's canvases on disk (task T104, decision 0025, UR60).
//
//   canvases/<name>.excalidraw   one canvas: Excalidraw's JSON, without the images
//   canvases/<name>.files/       its images by Excalidraw file id (PNG/JPEG/WebP/SVG/GIF)
//
// The main process is the only writer, as for tasks. A canvas file holds no image
// bytes, so it stays small, diffs as text and syncs well; the images sit next to it as
// ordinary files. An image cut from a PDF page remembers its page in the element's
// `customData.aecSource` (where the file is, which page, the file's size and time), so
// the window can say «файл обновлён» when the sheet was replaced.

import { createHash, randomUUID } from 'node:crypto'
import { existsSync } from 'node:fs'
import { mkdir, readdir, readFile, realpath, rm, stat, writeFile } from 'node:fs/promises'
import path from 'node:path'

import type {
  CanvasFile,
  CanvasInfo,
  CanvasLink,
  CanvasScene,
  CanvasSourceLink
} from '../../shared/workbench'

import { renameWithRetryAsync } from '../atomic-file'
import { attachmentPath, attachmentRoot, type SourceRoot } from './attachments-pure'

export const CANVAS_DIR = 'canvases'
const EXT = '.excalidraw'
/** The same names a canvas window's address accepts (`workbench-windows-pure.ts`). */
const NAME = /^[\p{L}\p{N}][\p{L}\p{N} _.()-]{0,119}$/u
const MIME_EXT: Record<string, string> = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/webp': 'webp',
  'image/gif': 'gif',
  'image/svg+xml': 'svg'
}
const EXT_MIME = Object.fromEntries(Object.entries(MIME_EXT).map(([mime, ext]) => [ext, mime]))
/** A canvas file larger than this is refused rather than read into the window. */
const MAX_SCENE_BYTES = 50 * 1024 * 1024
const FILE_ID = /^[A-Za-z0-9_-]{1,100}$/

export class CanvasError extends Error {}

/** Every write of a canvas — a window's save, the agent's change, an undo — runs here
 *  one after another, so a read for a write and the write itself see no other writer
 *  in between (review T107: an agent draw lost a person's save in that gap). */
const locks = new Map<string, Promise<unknown>>()

export function withCanvasLock<T>(
  vaultPath: string,
  name: string,
  job: () => Promise<T>
): Promise<T> {
  const key = `${vaultPath}\u0000${name}`
  const previous = locks.get(key) ?? Promise.resolve()
  const next = previous.then(job, job)
  const tail = next.catch(() => undefined)
  locks.set(key, tail)
  void tail.then(() => {
    if (locks.get(key) === tail) locks.delete(key)
  })
  return next
}

/** Windows device names: `CON.excalidraw` or `nul.files` opens the device, not a file
 *  (full review 2026-12-02, L16a). Checked on the part before the first dot. */
const DEVICE_NAME = /^(?:con|prn|aux|nul|com[0-9¹²³]|lpt[0-9¹²³])$/i

export function isCanvasName(name: string): boolean {
  return (
    NAME.test(name) &&
    !name.endsWith('.') &&
    !/\.(excalidraw|files)$/i.test(name) &&
    !DEVICE_NAME.test(name.split('.')[0].trimEnd())
  )
}

function check(name: string): string {
  if (!isCanvasName(name)) throw new CanvasError(`not a canvas name: ${name}`)
  return name
}

export function canvasPaths(vaultPath: string, name: string): { scene: string; files: string } {
  const dir = path.join(vaultPath, CANVAS_DIR)
  return { scene: path.join(dir, `${check(name)}${EXT}`), files: path.join(dir, `${name}.files`) }
}

/** The canvas a vault-relative path belongs to, or null. */
export function canvasOfPath(rel: string): string | null {
  const match = /^canvases\/([^/]+?)(?:\.excalidraw|\.files\/[^/]+)$/.exec(rel)
  return match && isCanvasName(match[1]) ? match[1] : null
}

async function atomicWrite(file: string, data: string | Buffer): Promise<void> {
  await mkdir(path.dirname(file), { recursive: true })
  const tmp = `${file}.${process.pid}.${randomUUID()}.tmp`
  await writeFile(tmp, data)
  try {
    await renameWithRetryAsync(tmp, file)
  } catch (error) {
    await rm(tmp, { force: true })
    throw error
  }
}

export async function listCanvases(vaultPath: string): Promise<CanvasInfo[]> {
  const dir = path.join(vaultPath, CANVAS_DIR)
  const names = await readdir(dir).catch(() => [] as string[])
  const out: CanvasInfo[] = []
  for (const file of names) {
    if (!file.endsWith(EXT)) continue
    const name = file.slice(0, -EXT.length)
    if (!isCanvasName(name)) continue
    const info = await stat(path.join(dir, file)).catch(() => null)
    if (info?.isFile()) out.push({ name, updatedAt: info.mtime.toISOString() })
  }
  return out.sort((a, b) => a.name.localeCompare(b.name))
}

const EMPTY_SCENE: CanvasScene = { elements: [], appState: { viewBackgroundColor: '#ffffff' } }

export async function createCanvas(vaultPath: string, name: string): Promise<CanvasInfo> {
  const { scene } = canvasPaths(vaultPath, name.trim())
  if (existsSync(scene)) throw new CanvasError(`a canvas named ${name} exists`)
  await writeScene(scene, EMPTY_SCENE)
  return { name: name.trim(), updatedAt: new Date().toISOString() }
}

function sceneJson(scene: CanvasScene): string {
  return `${JSON.stringify(
    {
      type: 'excalidraw',
      version: 2,
      source: 'aecpilot',
      elements: scene.elements,
      appState: scene.appState,
      files: {}
    },
    null,
    1
  )}\n`
}

async function writeScene(file: string, scene: CanvasScene): Promise<void> {
  await atomicWrite(file, sceneJson(scene))
}

/** A canvas as the window loads it: the scene and its images as data URLs. */
export async function readCanvas(
  vaultPath: string,
  name: string
): Promise<{ scene: CanvasScene; files: CanvasFile[]; version: string }> {
  const paths = canvasPaths(vaultPath, name)
  const info = await stat(paths.scene).catch(() => null)
  if (!info?.isFile()) throw new CanvasError(`no canvas named ${name}`)
  if (info.size > MAX_SCENE_BYTES) throw new CanvasError(`the canvas ${name} is too large`)
  const raw = await readFile(paths.scene, 'utf8')
  const scene = parseScene(raw)
  const files: CanvasFile[] = []
  for (const entry of await readdir(paths.files).catch(() => [] as string[])) {
    const dot = entry.lastIndexOf('.')
    const id = entry.slice(0, dot)
    const mimeType = EXT_MIME[entry.slice(dot + 1).toLowerCase()]
    if (dot <= 0 || !mimeType || !FILE_ID.test(id)) continue
    const bytes = await readFile(path.join(paths.files, entry))
    files.push({ id, mimeType, dataURL: `data:${mimeType};base64,${bytes.toString('base64')}` })
  }
  return { scene, files, version: versionOf(raw) }
}

export function versionOf(raw: string): string {
  return createHash('sha256').update(raw).digest('hex').slice(0, 16)
}

/** Excalidraw's JSON, cut to what a canvas keeps: elements and a few view settings. */
export function parseScene(raw: string): CanvasScene {
  let data: unknown
  try {
    data = JSON.parse(raw)
  } catch {
    throw new CanvasError('the canvas file is not JSON')
  }
  const record = (data ?? {}) as Record<string, unknown>
  const elements = Array.isArray(record.elements) ? record.elements : []
  const app = (record.appState ?? {}) as Record<string, unknown>
  const appState: CanvasScene['appState'] = {}
  if (typeof app.viewBackgroundColor === 'string')
    appState.viewBackgroundColor = app.viewBackgroundColor
  if (typeof app.gridSize === 'number' || app.gridSize === null) appState.gridSize = app.gridSize
  return { elements: elements as CanvasScene['elements'], appState }
}

/** Writes the scene and the images it does not have on disk yet. `base` is the version
 *  the window loaded: a canvas changed on disk since then is not overwritten. */
export async function saveCanvas(
  vaultPath: string,
  name: string,
  scene: CanvasScene,
  files: readonly CanvasFile[],
  base: string | null
): Promise<{ version: string }> {
  const paths = canvasPaths(vaultPath, name)
  if (base !== null) {
    const current = await readFile(paths.scene, 'utf8').catch(() => null)
    if (current !== null && versionOf(current) !== base) {
      throw new CanvasError('conflict: the canvas changed on disk')
    }
  }
  for (const file of files) await writeImage(paths.files, file)
  const json = sceneJson({
    elements: scene.elements,
    appState: parseScene(sceneJson(scene)).appState
  })
  await atomicWrite(paths.scene, json)
  return { version: versionOf(json) }
}

async function writeImage(dir: string, file: CanvasFile): Promise<void> {
  const ext = MIME_EXT[file.mimeType]
  if (!ext || !FILE_ID.test(file.id)) return
  const target = path.join(dir, `${file.id}.${ext}`)
  if (existsSync(target)) return
  const match = /^data:[^;,]+;base64,(.*)$/s.exec(file.dataURL)
  if (!match) return
  await atomicWrite(target, Buffer.from(match[1], 'base64'))
}

/** The linked files whose sheet changed since it was put on the canvas: element ids. */
/** The linked file on disk, or null when it is missing or — after links and junctions
 *  are followed — lies outside its root (stage 5 security review: a junction inside the
 *  project made a canvas read any file the person can read). */
async function linkedFile(
  vaultPath: string,
  sources: readonly SourceRoot[],
  link: { source: string; path: string }
): Promise<string | null> {
  const file = attachmentPath(link, vaultPath, sources)
  const root = attachmentRoot(link, vaultPath, sources)
  if (!file || !root) return null
  const [realFile, realRoot] = await Promise.all([
    realpath(file).catch(() => null),
    realpath(root).catch(() => null)
  ])
  if (!realFile || !realRoot) return null
  const rel = path.relative(realRoot, realFile)
  return rel && !rel.startsWith('..') && !path.isAbsolute(rel) ? realFile : null
}

export async function staleLinks(
  vaultPath: string,
  sources: readonly SourceRoot[],
  elements: CanvasScene['elements']
): Promise<{ id: string; missing: boolean }[]> {
  const out: { id: string; missing: boolean }[] = []
  for (const element of elements) {
    const link = sourceLink(element)
    if (!link || element.isDeleted) continue
    const file = await linkedFile(vaultPath, sources, { source: link.source, path: link.path })
    const info = file ? await stat(file).catch(() => null) : null
    if (!info?.isFile()) out.push({ id: String(element.id), missing: true })
    else if (info.size !== link.size || Math.round(info.mtimeMs) !== link.mtimeMs) {
      out.push({ id: String(element.id), missing: false })
    }
  }
  return out
}

export function sourceLink(element: Record<string, unknown>): CanvasSourceLink | null {
  const custom = element.customData as Record<string, unknown> | undefined
  const link = custom?.aecSource as Record<string, unknown> | undefined
  if (!link || typeof link.source !== 'string' || typeof link.path !== 'string') return null
  return {
    source: link.source,
    path: link.path,
    page: typeof link.page === 'number' ? link.page : 1,
    size: typeof link.size === 'number' ? link.size : -1,
    mtimeMs: typeof link.mtimeMs === 'number' ? link.mtimeMs : -1
  }
}

/** The bytes of a linked file and the size and time the link remembers. */
export async function readLinked(
  vaultPath: string,
  sources: readonly SourceRoot[],
  link: { source: string; path: string }
): Promise<{ bytes: Buffer; size: number; mtimeMs: number }> {
  const file = await linkedFile(vaultPath, sources, link)
  const info = file ? await stat(file).catch(() => null) : null
  if (!file || !info?.isFile()) throw new CanvasError(`no file ${link.path}`)
  if (info.size > 200 * 1024 * 1024) throw new CanvasError(`the file ${link.path} is too large`)
  return { bytes: await readFile(file), size: info.size, mtimeMs: Math.round(info.mtimeMs) }
}

/** Task T105 (UR61): the link of a live task card (`embeddable`) on a canvas. */
export const TASK_LINK = 'aec-task:'

/** The task an element shows (a live card) or is bound to, or null. */
export function taskOfElement(
  element: Record<string, unknown>
): { taskId: string; kind: 'card' | 'bound' } | null {
  if (element.isDeleted) return null
  if (element.type === 'embeddable' && typeof element.link === 'string') {
    if (element.link.startsWith(TASK_LINK)) {
      return { taskId: element.link.slice(TASK_LINK.length), kind: 'card' }
    }
  }
  const custom = element.customData as Record<string, unknown> | undefined
  if (typeof custom?.aecTask === 'string' && custom.aecTask) {
    return { taskId: custom.aecTask, kind: 'bound' }
  }
  return null
}

/** Task T105 (UR61): where `taskId` is on the project's canvases. Reads every canvas
 *  file; canvases are few and their files hold no images, so this stays quick. */
export async function canvasLinks(vaultPath: string, taskId: string): Promise<CanvasLink[]> {
  const out: CanvasLink[] = []
  if (!taskId) return out
  for (const canvas of await listCanvases(vaultPath)) {
    const raw = await readFile(canvasPaths(vaultPath, canvas.name).scene, 'utf8').catch(() => '')
    if (!raw.includes(taskId)) continue
    let scene: CanvasScene
    try {
      scene = parseScene(raw)
    } catch {
      continue
    }
    for (const element of scene.elements) {
      const link = taskOfElement(element)
      if (link?.taskId === taskId) {
        out.push({ canvas: canvas.name, element: String(element.id), kind: link.kind })
      }
    }
  }
  return out
}
