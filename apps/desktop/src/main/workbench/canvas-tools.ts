// The agent's tools for the project's canvases (task T106, decision 0025, UR62).
//
// Six tools, so that the `aec-workbench` server stays within the 15–20 tools decision
// 0025 allows: list, read (the objects as text, and the canvas as a picture for a model
// with vision), create, draw (shapes or a Mermaid diagram), remove, and annotate (a
// comment on an object, or binding it to a task).
//
// Excalidraw runs only in a browser, so turning the agent's shapes into Excalidraw
// elements and drawing a picture go to the hidden helper window (`canvas-helper.ts`);
// the files are written here, by the main process, as every canvas file is. Each change
// is journaled with the agent's request, so «Отменить правки агента за этот запрос»
// puts the canvas back (`restoreCanvas`). Removing a live task card asks the person
// first, as deleting a task does.

import { existsSync } from 'node:fs'
import { readFile, rm } from 'node:fs/promises'

import { mainT } from '../i18n'

import type { CanvasFile, CanvasScene } from '../../shared/workbench'

import type { HelperJob } from './canvas-helper'
import {
  canvasPaths,
  CanvasError,
  createCanvas,
  isCanvasName,
  listCanvases,
  parseScene,
  readCanvas,
  saveCanvas,
  sourceLink,
  TASK_LINK,
  taskOfElement,
  withCanvasLock
} from './canvas-store'
import type { Actor, TaskService } from './task-service'
import type { ToolDefinition } from './workbench-tools'

type Element = Record<string, unknown> & { id: string }

export interface CanvasToolHost {
  /** The open local project's folder, or null. */
  vaultPath: () => string | null
  /** Runs a job in the hidden canvas window. */
  helper: <T>(job: HelperJob) => Promise<T>
  /** Tells the windows that a canvas changed (or the list, for null). */
  changed: (name: string | null) => void
}

export type ToolContent =
  { type: 'text'; text: string } | { type: 'image'; data: string; mimeType: string }

const NAME = { type: 'string', description: 'The canvas name, from canvases_list' }
const IDS = {
  type: 'array',
  items: { type: 'string' },
  description: 'Element ids from canvas_read'
}
/** More shapes than this in one call is not a drawing but a dump. */
const MAX_SHAPES = 400
const SHAPE_TYPES = new Set(['rectangle', 'ellipse', 'diamond', 'arrow', 'line', 'text'])
/** A Mermaid definition longer than this would hold the hidden window for long. */
const MAX_MERMAID = 20_000
/** The gap between what is on a canvas and a new drawing next to it. */
const GAP = 120

export const CANVAS_TOOLS: ToolDefinition[] = [
  {
    name: 'canvases_list',
    description: 'The project canvases (Excalidraw boards in canvases/), by name.',
    inputSchema: { type: 'object', properties: {} }
  },
  {
    name: 'canvas_read',
    description:
      'What is on a canvas: every object with its id, type, position, text, the task it shows ' +
      'or is bound to, its comments and the PDF sheet it was cut from. With image: true also a ' +
      'PNG of the whole canvas for a model that can see.',
    inputSchema: {
      type: 'object',
      properties: { name: NAME, image: { type: 'boolean' } },
      required: ['name']
    }
  },
  {
    name: 'canvas_create',
    description: 'Creates an empty canvas.',
    inputSchema: { type: 'object', properties: { name: NAME }, required: ['name'] }
  },
  {
    name: 'canvas_draw',
    description:
      'Draws on a canvas next to what is already there: either shapes, or a Mermaid diagram ' +
      '(flowchart, sequence, class). Shapes are Excalidraw element skeletons: ' +
      '{type: rectangle|ellipse|diamond|arrow|line|text, x, y, width?, height?, text? (for text), ' +
      'label?: {text}, strokeColor?, backgroundColor?, id? (to bind arrows), ' +
      'start?/end?: {id} (arrows)}. Coordinates are your own; the drawing is moved to free space.',
    inputSchema: {
      type: 'object',
      properties: {
        name: NAME,
        shapes: { type: 'array', items: { type: 'object' } },
        mermaid: { type: 'string', description: 'A Mermaid definition instead of shapes' }
      },
      required: ['name']
    }
  },
  {
    name: 'canvas_remove',
    description: 'Removes objects from a canvas. Removing a live task card asks the person first.',
    inputSchema: {
      type: 'object',
      properties: { name: NAME, ids: IDS },
      required: ['name', 'ids']
    }
  },
  {
    name: 'canvas_annotate',
    description:
      'On one object of a canvas: adds a comment, and/or binds it to a task (task_id) or ' +
      'unbinds it (task_id: "").',
    inputSchema: {
      type: 'object',
      properties: {
        name: NAME,
        id: { type: 'string', description: 'The element id' },
        comment: { type: 'string' },
        task_id: { type: 'string' }
      },
      required: ['name', 'id']
    }
  }
]

export const CANVAS_TOOL_NAMES = new Set(CANVAS_TOOLS.map((tool) => tool.name))

function str(value: unknown): string {
  return typeof value === 'string' ? value : ''
}

function nonce(): number {
  return Math.floor(Math.random() * 2 ** 31)
}

/** An element changed by the main process: Excalidraw takes the higher version. */
function bump(element: Element, patch: Record<string, unknown>, floor = 0): Element {
  return {
    ...element,
    ...patch,
    version: Math.max(Number(element.version) || 1, floor) + 1,
    versionNonce: nonce(),
    updated: Date.now()
  }
}

function alive(elements: readonly Element[]): Element[] {
  return elements.filter((element) => !element.isDeleted)
}

/** The elements of a canvas as stored, without reading its images; null — no canvas. */
export async function readCanvasElements(
  vaultPath: string,
  name: string
): Promise<Element[] | null> {
  const { scene } = canvasPaths(vaultPath, name)
  const raw = await readFile(scene, 'utf8').catch(() => null)
  if (raw === null) return null
  return parseScene(raw).elements as Element[]
}

async function sceneOf(vaultPath: string, name: string): Promise<CanvasScene> {
  const raw = await readFile(canvasPaths(vaultPath, name).scene, 'utf8').catch(() => null)
  if (raw === null) throw new CanvasError(mainT('canvas.agent.noCanvas', name))
  return parseScene(raw)
}

/** The objects as the agent and «Отправить выделенное агенту» read them: no styling,
 *  the text of a shape folded into it, positions rounded. */
export function describeElements(
  elements: readonly Element[],
  only?: ReadonlySet<string>
): Record<string, unknown>[] {
  const live = alive(elements)
  const byId = new Map(live.map((element) => [element.id, element]))
  const out: Record<string, unknown>[] = []
  for (const element of live) {
    if (only && !only.has(element.id)) continue
    // A label is listed with its shape; picked alone it still counts, as the text it is.
    const container = String(element.containerId ?? '')
    if (element.type === 'text' && byId.has(container) && (!only || only.has(container))) continue
    const one: Record<string, unknown> = {
      id: element.id,
      type: element.type,
      x: Math.round(Number(element.x) || 0),
      y: Math.round(Number(element.y) || 0),
      width: Math.round(Number(element.width) || 0),
      height: Math.round(Number(element.height) || 0)
    }
    if (element.type === 'text') one.text = element.text
    const bound = Array.isArray(element.boundElements) ? element.boundElements : []
    for (const ref of bound as { id?: unknown; type?: unknown }[]) {
      const label = ref.type === 'text' ? byId.get(String(ref.id)) : undefined
      if (label) one.text = label.text
    }
    const start = (element.startBinding as { elementId?: unknown } | null)?.elementId
    const end = (element.endBinding as { elementId?: unknown } | null)?.elementId
    if (start) one.from = start
    if (end) one.to = end
    const task = taskOfElement(element)
    if (task) one[task.kind === 'card' ? 'taskCard' : 'task'] = task.taskId
    const custom = element.customData as Record<string, unknown> | undefined
    if (Array.isArray(custom?.aecComments) && custom.aecComments.length) {
      one.comments = custom.aecComments
    }
    if (custom?.aecKind === 'sticker') one.sticker = true
    const source = sourceLink(element)
    if (source) one.sheet = { source: source.source, path: source.path, page: source.page }
    if (Array.isArray(element.groupIds) && element.groupIds.length) one.groups = element.groupIds
    out.push(one)
  }
  return out
}

function box(elements: readonly Element[]): { minX: number; minY: number; maxX: number } | null {
  const live = alive(elements)
  if (live.length === 0) return null
  let minX = Infinity
  let minY = Infinity
  let maxX = -Infinity
  for (const element of live) {
    const x = Number(element.x) || 0
    const y = Number(element.y) || 0
    minX = Math.min(minX, x)
    minY = Math.min(minY, y)
    maxX = Math.max(maxX, x + (Number(element.width) || 0))
  }
  return { minX, minY, maxX }
}

/** A drawing put to the right of what is on the canvas, top-aligned with it. */
export function placeNextTo(existing: readonly Element[], drawing: readonly Element[]): Element[] {
  const there = box(existing)
  const own = box(drawing)
  if (!there || !own) return [...drawing]
  const dx = there.maxX + GAP - own.minX
  const dy = there.minY - own.minY
  return drawing.map((element) => ({
    ...element,
    x: (Number(element.x) || 0) + dx,
    y: (Number(element.y) || 0) + dy
  }))
}

function shapesOf(value: unknown): Record<string, unknown>[] {
  if (!Array.isArray(value) || value.length === 0) {
    throw new CanvasError(mainT('canvas.agent.noShapes'))
  }
  if (value.length > MAX_SHAPES) throw new CanvasError(mainT('canvas.agent.tooMany', MAX_SHAPES))
  return value.map((raw, index) => {
    const shape = raw && typeof raw === 'object' ? { ...(raw as Record<string, unknown>) } : {}
    if (!SHAPE_TYPES.has(str(shape.type))) {
      throw new CanvasError(mainT('canvas.agent.badShape', index, str(shape.type)))
    }
    shape.x = Number(shape.x) || 0
    shape.y = Number(shape.y) || 0
    // Only Excalidraw's drawing fields; nothing that would claim a task or a sheet.
    delete shape.customData
    delete shape.link
    delete shape.fileId
    if (shape.label && typeof shape.label === 'object') {
      const { text, fontSize, strokeColor } = shape.label as Record<string, unknown>
      shape.label = {
        text: str(text),
        ...(fontSize ? { fontSize } : {}),
        ...(strokeColor ? { strokeColor } : {})
      }
    }
    return shape
  })
}

/** An element of the agent's drawing as drawing only: no link to open (a Mermaid
 *  `click`, a label's link), no task or sheet claimed through Excalidraw's own fields. */
/** The element whose order key (`index`) sorts last, or undefined. */
export function lastInOrder(elements: readonly Element[]): Element | undefined {
  let last: Element | undefined
  for (const element of elements) {
    const key = typeof element.index === 'string' ? element.index : ''
    if (key && (!last || key > String(last.index))) last = element
  }
  return last
}

function drawingOnly(element: Element): Element {
  const rest: Element = { ...element, link: null }
  delete rest.customData
  return rest
}

async function save(
  vaultPath: string,
  name: string,
  scene: CanvasScene,
  elements: Element[],
  files: CanvasFile[] = []
): Promise<void> {
  await saveCanvas(
    vaultPath,
    name,
    { elements: elements as CanvasScene['elements'], appState: scene.appState },
    files,
    null
  )
}

function canvasName(value: unknown): string {
  const name = str(value).trim()
  if (!isCanvasName(name)) throw new CanvasError(mainT('canvas.badName'))
  return name
}

export async function callCanvasTool(
  tool: string,
  args: Record<string, unknown>,
  ctx: {
    service: TaskService
    host: CanvasToolHost
    actor: Actor
    confirm: (question: { message: string; detail: string }) => Promise<boolean>
  }
): Promise<{ content: ToolContent[]; isError?: boolean }> {
  const { service, host, actor } = ctx
  const vaultPath = host.vaultPath()
  if (!vaultPath) throw new CanvasError(mainT('tasks.agent.noProject'))
  const text = (value: unknown): { content: ToolContent[] } => ({
    content: [{ type: 'text', text: JSON.stringify(value, null, 1) }]
  })

  if (tool === 'canvases_list') return text(await listCanvases(vaultPath))

  const name = canvasName(args.name)

  /** One change of the canvas: read, edit and write under the canvas's lock, so no
   *  window save slips in between; journaled with the request, then the windows hear. */
  const change = async (
    edit: (before: Element[]) => Element[],
    files: CanvasFile[] = []
  ): Promise<{ before: Element[]; after: Element[] }> => {
    const done = await withCanvasLock(vaultPath, name, async () => {
      const scene = await sceneOf(vaultPath, name)
      const before = scene.elements as Element[]
      const after = edit(before)
      await save(vaultPath, name, scene, after, files)
      await service.journalCanvas(name, before, after, actor)
      return { before, after }
    })
    host.changed(name)
    return done
  }

  if (tool === 'canvas_create') {
    const created = await withCanvasLock(vaultPath, name, async () => {
      const made = await createCanvas(vaultPath, name)
      await service.journalCanvas(name, null, [], actor)
      return made
    })
    host.changed(name)
    host.changed(null)
    return text(created)
  }

  if (tool === 'canvas_read') {
    const scene = await sceneOf(vaultPath, name)
    const elements = scene.elements as Element[]
    const content: ToolContent[] = [
      { type: 'text', text: JSON.stringify({ name, objects: describeElements(elements) }, null, 1) }
    ]
    if (args.image === true && alive(elements).length > 0) {
      const { files } = await readCanvas(vaultPath, name)
      const used = new Set(
        alive(elements)
          .map((element) => str(element.fileId))
          .filter(Boolean)
      )
      const png = await host.helper<{ base64: string }>({
        kind: 'render',
        elements: alive(elements),
        files: files.filter((file) => used.has(file.id))
      })
      content.push({ type: 'image', data: png.base64, mimeType: 'image/png' })
    }
    return { content }
  }

  if (tool === 'canvas_draw') {
    // The element last in the canvas's order: the drawing's order keys go after it.
    const anchor = lastInOrder((await sceneOf(vaultPath, name)).elements as Element[])
    const definition = str(args.mermaid).trim()
    if (definition.length > MAX_MERMAID) {
      throw new CanvasError(mainT('canvas.agent.tooLong', MAX_MERMAID))
    }
    // The drawing is made first, outside the lock: Mermaid can take seconds.
    const made = definition
      ? await host.helper<{ elements: Element[]; files: CanvasFile[] }>({
          kind: 'mermaid',
          definition,
          anchor
        })
      : {
          elements: await host.helper<Element[]>({
            kind: 'convert',
            skeletons: shapesOf(args.shapes),
            anchor
          }),
          files: []
        }
    const clean = made.elements.map(drawingOnly)
    let added: string[] = []
    await change((before) => {
      const taken = new Set(before.map((element) => element.id))
      if (clean.some((element) => taken.has(element.id))) {
        throw new CanvasError(mainT('canvas.agent.idTaken'))
      }
      const drawing = placeNextTo(before, clean)
      added = drawing.map((element) => element.id)
      return [...before, ...drawing]
    }, made.files)
    return text({ added })
  }

  if (tool === 'canvas_remove') {
    const asked = new Set(Array.isArray(args.ids) ? args.ids.map(String) : [])
    /** The objects to remove; a shape's label goes with it. */
    const pick = (elements: readonly Element[]): Set<string> => {
      const ids = new Set(asked)
      for (const element of alive(elements)) {
        if (ids.has(String(element.containerId ?? ''))) ids.add(element.id)
      }
      return new Set(
        alive(elements)
          .filter((element) => ids.has(element.id))
          .map((e) => e.id)
      )
    }
    const now = (await sceneOf(vaultPath, name)).elements as Element[]
    const picked = pick(now)
    if (picked.size === 0) throw new CanvasError(mainT('canvas.agent.noObjects'))
    const cards = alive(now).filter(
      (element) => picked.has(element.id) && str(element.link).startsWith(TASK_LINK)
    )
    if (cards.length > 0) {
      const titles = cards.map((card) => {
        const id = str(card.link).slice(TASK_LINK.length)
        return service.list().find((task) => task.id === id)?.title ?? id
      })
      const yes = await ctx.confirm({
        message: mainT('canvas.agent.confirmCards', cards.length, name),
        detail: titles.map((title) => `• ${title}`).join('\n')
      })
      if (!yes)
        return { content: [{ type: 'text', text: mainT('tasks.agent.declined') }], isError: true }
    }
    let removed: string[] = []
    await change((before) => {
      // Only what the person agreed to: a card added since the question stays.
      const ids = pick(before)
      for (const id of ids) {
        const element = before.find((one) => one.id === id)
        if (str(element?.link).startsWith(TASK_LINK) && !cards.some((card) => card.id === id)) {
          ids.delete(id)
        }
      }
      removed = [...ids]
      return before.map((element) =>
        ids.has(element.id) && !element.isDeleted ? bump(element, { isDeleted: true }) : element
      )
    })
    return text({ removed })
  }

  if (tool === 'canvas_annotate') {
    const id = str(args.id)
    const comment = str(args.comment).trim()
    const taskId = typeof args.task_id === 'string' ? args.task_id.trim() : null
    if (taskId && !service.list().some((task) => task.id === taskId)) {
      throw new CanvasError(mainT('tasks.agent.noTask', taskId))
    }
    let custom: Record<string, unknown> = {}
    await change((before) => {
      const target = alive(before).find((element) => element.id === id)
      if (!target) throw new CanvasError(mainT('canvas.agent.noObjects'))
      custom = { ...((target.customData as Record<string, unknown> | undefined) ?? {}) }
      if (comment) {
        const list = Array.isArray(custom.aecComments) ? custom.aecComments : []
        custom.aecComments = [
          ...list,
          { author: mainT('tasks.agent.author'), at: new Date().toISOString(), text: comment }
        ]
      }
      if (taskId) custom.aecTask = taskId
      else if (taskId === '') delete custom.aecTask
      return before.map((element) =>
        element.id === id ? bump(element, { customData: custom }) : element
      )
    })
    return text({ id, customData: custom })
  }

  throw new CanvasError(`unknown tool ${tool}`)
}

/** The ids whose element differs between two states of a canvas (by version and by
 *  being there): what one journal step changed. */
export function touchedIds(
  before: readonly Element[] | null,
  after: readonly Element[] | null
): Set<string> {
  const mark = (list: readonly Element[] | null): Map<string, number> =>
    new Map(alive(list ?? []).map((element) => [element.id, Number(element.version) || 0]))
  const a = mark(before)
  const b = mark(after)
  const out = new Set<string>()
  for (const [id, version] of a) if (b.get(id) !== version) out.add(id)
  for (const [id, version] of b) if (a.get(id) !== version) out.add(id)
  return out
}

/** The state of `ids` in a canvas, for comparing two states: version or absent. */
export function stateOf(elements: readonly Element[] | null, ids: ReadonlySet<string>): string {
  const live = new Map(alive(elements ?? []).map((element) => [element.id, element.version]))
  return JSON.stringify([...ids].sort().map((id) => [id, live.get(id) ?? null]))
}

/** Whether someone changed a canvas after the agent: `last` is the state the journal
 *  knows, `current` the file now. Only the objects the agent's step changed count, so a
 *  person's work elsewhere on the canvas is no conflict; for a canvas the step created
 *  every object counts, since its undo deletes the canvas. */
export function canvasChanged(
  step: { before: readonly Element[] | null; after: readonly Element[] | null },
  last: readonly Element[] | null,
  current: readonly Element[] | null
): boolean {
  if ((last === null) !== (current === null)) return true
  const ids =
    step.before === null
      ? new Set([...alive(last ?? []), ...alive(current ?? [])].map((element) => element.id))
      : touchedIds(step.before, step.after)
  return stateOf(last, ids) !== stateOf(current, ids)
}

/** The undo of one canvas step: the objects the step changed go back to `before`; the
 *  others stay as they are now, so a person's later work elsewhere on the canvas is
 *  kept. A canvas the step created (`before` null) is deleted with its images. */
export async function restoreCanvas(
  vaultPath: string,
  name: string,
  before: readonly Element[] | null,
  after: readonly Element[] | null
): Promise<void> {
  return withCanvasLock(vaultPath, name, () => restoreNow(vaultPath, name, before, after))
}

async function restoreNow(
  vaultPath: string,
  name: string,
  before: readonly Element[] | null,
  after: readonly Element[] | null
): Promise<void> {
  const paths = canvasPaths(vaultPath, name)
  if (before === null) {
    await rm(paths.scene, { force: true })
    if (existsSync(paths.files)) await rm(paths.files, { recursive: true, force: true })
    return
  }
  const touched = touchedIds(before, after)
  const raw = await readFile(paths.scene, 'utf8').catch(() => null)
  const scene = raw === null ? { elements: [], appState: {} } : parseScene(raw)
  const current = scene.elements as Element[]
  const old = new Map(before.map((element) => [element.id, element]))
  const seen = new Set<string>()
  const next: Element[] = []
  for (const element of current) {
    seen.add(element.id)
    if (!touched.has(element.id)) {
      next.push(element)
      continue
    }
    const was = old.get(element.id)
    const floor = Number(element.version) || 0
    next.push(
      was && !was.isDeleted
        ? bump(was, {}, floor)
        : element.isDeleted
          ? element
          : bump(element, { isDeleted: true })
    )
  }
  for (const id of touched) {
    const was = old.get(id)
    if (!seen.has(id) && was && !was.isDeleted) next.push(bump(was, {}))
  }
  await saveCanvas(
    vaultPath,
    name,
    { elements: next as CanvasScene['elements'], appState: scene.appState },
    [],
    null
  )
}
