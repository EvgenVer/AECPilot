// The agent's canvas tools (task T106, UR62) on a temporary folder, with a stand-in for
// the hidden Excalidraw window: a drawing goes next to what is there, is journaled with
// the request and undone with it (AC18 п. 4 at the file level), a person's later work
// elsewhere on the canvas survives the undo, and removing a live task card asks first.

import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'

import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import type { HelperJob } from './canvas-helper'
import { canvasPaths, saveCanvas } from './canvas-store'
import {
  canvasChanged,
  describeElements,
  lastInOrder,
  readCanvasElements,
  restoreCanvas,
  type CanvasToolHost
} from './canvas-tools'
import { TaskService } from './task-service'
import { callWorkbenchTool, undoRequestAsking, type ToolContext } from './workbench-tools'

type El = Record<string, unknown> & { id: string }

let vault: string
let service: TaskService
let request: { id: string; text: string }
let answers: boolean[]
let asked: string[]
let jobs: HelperJob['kind'][]
let changed: (string | null)[]
let counter = 0

/** Excalidraw's `convertToExcalidrawElements`, as far as these tests need it. */
function convert(skeletons: unknown[]): El[] {
  const out: El[] = []
  for (const raw of skeletons as Record<string, unknown>[]) {
    counter += 1
    const id = `el${counter}`
    const { label, ...rest } = raw as { label?: { text: string } } & Record<string, unknown>
    const shape: El = { width: 100, height: 50, ...rest, id, version: 1, isDeleted: false }
    if (label) {
      shape.boundElements = [{ id: `${id}-t`, type: 'text' }]
      out.push(shape, {
        id: `${id}-t`,
        type: 'text',
        text: label.text,
        containerId: id,
        x: shape.x,
        y: shape.y,
        width: 80,
        height: 20,
        version: 1
      })
    } else out.push(shape)
  }
  return out
}

const host: CanvasToolHost = {
  vaultPath: () => vault,
  helper: async <T>(job: HelperJob): Promise<T> => {
    jobs.push(job.kind)
    if (job.kind === 'convert') return convert(job.skeletons) as T
    if (job.kind === 'mermaid') {
      return {
        elements: convert([
          { type: 'rectangle', x: 0, y: 0, label: { text: 'Нагрузка' } },
          { type: 'rectangle', x: 0, y: 200, label: { text: 'Опора' } }
        ]),
        files: []
      } as T
    }
    return { base64: 'iVBORw0KGgo=' } as T
  },
  changed: (name) => changed.push(name)
}

const ctx: ToolContext = {
  service: () => service,
  request: () => request,
  confirm: async ({ message }) => {
    asked.push(message)
    return answers.shift() ?? false
  },
  canvas: host
}

async function call(
  name: string,
  args: unknown
): Promise<{ ok: boolean; text: string; images: number }> {
  const result = await callWorkbenchTool(name, args, ctx)
  const first = result.content[0]
  return {
    ok: !result.isError,
    text: first?.type === 'text' ? first.text : '',
    images: result.content.filter((one) => one.type === 'image').length
  }
}

async function elements(name = 'Узел'): Promise<El[]> {
  return ((await readCanvasElements(vault, name)) ?? []).filter((one) => !one.isDeleted)
}

/** A person's change in the canvas window: the file written as a window save writes it. */
async function personSaves(name: string, change: (list: El[]) => El[]): Promise<void> {
  const all = (await readCanvasElements(vault, name)) ?? []
  await saveCanvas(vault, name, { elements: change(all) as never, appState: {} }, [], null)
}

beforeEach(async () => {
  vault = mkdtempSync(path.join(tmpdir(), 'aec-canvas-tools-'))
  service = await TaskService.open({
    vaultPath: vault,
    labels: { untitled: 'Без названия', newTask: 'Новая задача', statuses: { todo: 'К работе' } },
    today: () => '2026-11-28',
    canvases: {
      read: (name) => readCanvasElements(vault, name),
      restore: (name, before, after) =>
        restoreCanvas(vault, name, before as El[] | null, after as El[] | null),
      changed: (step, last, current) =>
        canvasChanged(step as never, last as El[] | null, current as El[] | null)
    }
  })
  request = { id: 'req-1', text: 'нарисуй схему нагрузок' }
  answers = []
  asked = []
  jobs = []
  changed = []
})

afterEach(async () => {
  await service.close()
  rmSync(vault, { recursive: true, force: true })
})

describe('the agent on canvases', () => {
  it('draws next to what is there, and the undo of its request removes the drawing whole', async () => {
    request = { id: 'req-0', text: 'холст' }
    expect((await call('canvas_create', { name: 'Узел' })).ok).toBe(true)
    await personSaves('Узел', () => [
      { id: 'sheet', type: 'rectangle', x: 0, y: 0, width: 600, height: 400, version: 3 }
    ])
    request = { id: 'req-1', text: 'нарисуй схему нагрузок' }
    const drawn = await call('canvas_draw', {
      name: 'Узел',
      shapes: [
        { type: 'rectangle', x: 10, y: 10, label: { text: 'q = 5 кН/м' } },
        { type: 'arrow', x: 10, y: 100, customData: { aecTask: 'нельзя' } }
      ]
    })
    expect(drawn.ok).toBe(true)
    expect(jobs).toEqual(['convert'])
    const after = await elements()
    expect(after).toHaveLength(4)
    const box = after.find((one) => one.id !== 'sheet' && one.type === 'rectangle')!
    // To the right of the sheet (600 + gap), top-aligned with it.
    expect(box.x).toBeGreaterThan(600)
    expect(box.y).toBe(0)
    // The agent cannot bind a shape to a task through drawing fields.
    expect(after.find((one) => one.type === 'arrow')?.customData).toBeUndefined()
    expect(changed).toContain('Узел')

    const outcome = await undoRequestAsking(service, 'req-1', { kind: 'human' }, ctx.confirm)
    expect(outcome.kind).toBe('done')
    expect(asked).toHaveLength(0)
    expect((await elements()).map((one) => one.id)).toEqual(['sheet'])
    // Done once: the same undo again finds nothing.
    expect((await undoRequestAsking(service, 'req-1', { kind: 'human' }, ctx.confirm)).kind).toBe(
      'nothing'
    )
  })

  it("keeps a person's later work elsewhere on the canvas, and asks before overwriting the agent's object they changed", async () => {
    await call('canvas_create', { name: 'Узел' })
    request = { id: 'req-2', text: 'добавь опору' }
    await call('canvas_draw', { name: 'Узел', shapes: [{ type: 'ellipse', x: 0, y: 0 }] })
    const [agent] = await elements()
    // The person adds a sticker of their own: no conflict for the agent's ellipse.
    await personSaves('Узел', (list) => [
      ...list,
      { id: 'mine', type: 'rectangle', x: 500, y: 0, width: 10, height: 10, version: 1 }
    ])
    let plan = await service.planUndo('req-2')
    expect(plan.conflicts).toHaveLength(0)
    // Then moves the agent's ellipse: now it is a conflict.
    await personSaves('Узел', (list) =>
      list.map((one) => (one.id === agent.id ? { ...one, x: 77, version: 5 } : one))
    )
    plan = await service.planUndo('req-2')
    expect(plan.conflicts.map((one) => one.label)).toEqual(['canvas Узел'])
    // Asking again does not journal the same outside change twice; the sticker alone
    // was no change of the agent's objects and was not journaled at all.
    await service.planUndo('req-2')
    const journal = readFileSync(path.join(vault, '.aecpilot', 'workbench-journal.jsonl'), 'utf8')
    expect(journal.split('\n').filter((line) => line.includes('"external"'))).toHaveLength(1)

    answers = [false]
    const kept = await undoRequestAsking(service, 'req-2', { kind: 'human' }, ctx.confirm)
    expect(kept).toMatchObject({ kind: 'done', restored: [], kept: ['canvas Узел'] })
    expect((await elements()).map((one) => one.id).sort()).toEqual([agent.id, 'mine'].sort())

    answers = [true]
    const over = await undoRequestAsking(service, 'req-2', { kind: 'human' }, ctx.confirm)
    expect(over).toMatchObject({ kind: 'done', restored: ['canvas Узел'] })
    expect((await elements()).map((one) => one.id)).toEqual(['mine'])
  })

  it('a canvas the request created goes away with its undo, after the yes', async () => {
    await call('canvas_create', { name: 'Схема' })
    await call('canvas_draw', { name: 'Схема', mermaid: 'flowchart TD; A-->B' })
    expect(jobs).toEqual(['mermaid'])
    expect(await elements('Схема')).toHaveLength(4)
    answers = [false]
    expect((await call('agent_request_undo', { request_id: 'req-1' })).ok).toBe(false)
    expect(existsSync(canvasPaths(vault, 'Схема').scene)).toBe(true)
    answers = [true]
    expect((await call('agent_request_undo', { request_id: 'req-1' })).ok).toBe(true)
    expect(existsSync(canvasPaths(vault, 'Схема').scene)).toBe(false)
    expect(asked[0]).toContain('Созданные им задачи будут удалены (1)')
  })

  it('reads the objects as text — labels with their shapes, tasks, comments, sheets — and a picture on request', async () => {
    const task = await service.create({ title: 'Анкеровка' }, { kind: 'human' })
    await call('canvas_create', { name: 'Узел' })
    await personSaves('Узел', () => [
      {
        id: 'box',
        type: 'rectangle',
        x: 1.4,
        y: 2.6,
        width: 10,
        height: 10,
        version: 1,
        boundElements: [{ id: 'box-t', type: 'text' }]
      },
      { id: 'box-t', type: 'text', text: 'У-5', containerId: 'box', x: 0, y: 0, version: 1 },
      { id: 'card', type: 'embeddable', link: `aec-task:${task.id}`, x: 0, y: 0, version: 1 },
      {
        id: 'pdf',
        type: 'image',
        x: 0,
        y: 0,
        version: 1,
        customData: {
          aecSource: { source: 'project', path: 'КЖ/лист 3.pdf', page: 2 },
          aecComments: [
            { author: 'Иван', at: '2026-11-28T10:00:00.000Z', text: 'проверить анкеровку' }
          ]
        }
      },
      { id: 'gone', type: 'ellipse', x: 0, y: 0, version: 2, isDeleted: true }
    ])
    const read = await call('canvas_read', { name: 'Узел' })
    const objects = (JSON.parse(read.text) as { objects: Record<string, unknown>[] }).objects
    expect(objects.map((one) => one.id)).toEqual(['box', 'card', 'pdf'])
    expect(objects[0]).toMatchObject({ text: 'У-5', x: 1, y: 3 })
    expect(objects[1]).toMatchObject({ taskCard: task.id })
    expect(objects[2]).toMatchObject({ sheet: { path: 'КЖ/лист 3.pdf', page: 2 } })
    expect(JSON.stringify(objects[2].comments)).toContain('проверить анкеровку')
    expect(read.images).toBe(0)
    const seen = await call('canvas_read', { name: 'Узел', image: true })
    expect(seen.images).toBe(1)
    expect(jobs).toEqual(['render'])
    // «Отправить выделенное агенту»: only the picked ones; a label picked alone still counts.
    const picked = describeElements(
      (await readCanvasElements(vault, 'Узел')) as El[],
      new Set(['box-t'])
    )
    expect(picked).toMatchObject([{ id: 'box-t', text: 'У-5' }])
  })

  it('removing a live task card asks first; a shape goes with its label', async () => {
    const task = await service.create({ title: 'Анкеровка' }, { kind: 'human' })
    await call('canvas_create', { name: 'Узел' })
    await personSaves('Узел', () => [
      { id: 'card', type: 'embeddable', link: `aec-task:${task.id}`, x: 0, y: 0, version: 1 },
      { id: 'box', type: 'rectangle', x: 0, y: 0, version: 1 },
      { id: 'box-t', type: 'text', text: 'У-5', containerId: 'box', x: 0, y: 0, version: 1 }
    ])
    answers = [false]
    expect((await call('canvas_remove', { name: 'Узел', ids: ['card', 'box'] })).ok).toBe(false)
    expect(asked[0]).toContain('карточки задач (1)')
    expect(await elements()).toHaveLength(3)
    expect((await call('canvas_remove', { name: 'Узел', ids: ['box'] })).ok).toBe(true)
    expect((await elements()).map((one) => one.id)).toEqual(['card'])
    expect(asked).toHaveLength(1)
  })

  it('comments on an object and binds it to a task; an unknown task is refused', async () => {
    const task = await service.create({ title: 'Анкеровка' }, { kind: 'human' })
    await call('canvas_create', { name: 'Узел' })
    await personSaves('Узел', () => [{ id: 'box', type: 'rectangle', x: 0, y: 0, version: 1 }])
    expect(
      (
        await call('canvas_annotate', {
          name: 'Узел',
          id: 'box',
          comment: 'узел не по КЖ',
          task_id: task.id
        })
      ).ok
    ).toBe(true)
    const [box] = await elements()
    expect(box.customData).toMatchObject({
      aecTask: task.id,
      aecComments: [{ author: 'Агент', text: 'узел не по КЖ' }]
    })
    expect(Number(box.version)).toBe(2)
    expect(
      (await call('canvas_annotate', { name: 'Узел', id: 'box', task_id: 'нет-такой' })).ok
    ).toBe(false)
    expect((await call('canvas_annotate', { name: 'Узел', id: 'box', task_id: '' })).ok).toBe(true)
    expect((await elements())[0].customData).not.toHaveProperty('aecTask')
  })

  it("a person's save while the helper draws is kept; the agent's link fields are dropped (review T107)", async () => {
    await call('canvas_create', { name: 'Узел' })
    let release: () => void = () => undefined
    const gate = new Promise<void>((resolve) => (release = resolve))
    const slow: ToolContext = {
      ...ctx,
      canvas: {
        ...host,
        helper: async <T>(job: HelperJob): Promise<T> => {
          await gate
          return host.helper<T>(job)
        }
      }
    }
    const drawing = callWorkbenchTool(
      'canvas_draw',
      {
        name: 'Узел',
        shapes: [{ type: 'rectangle', x: 0, y: 0, label: { text: 'q', link: 'https://x' } }]
      },
      slow
    )
    // The person's stroke saved while the drawing is being made.
    await personSaves('Узел', (list) => [
      ...list,
      { id: 'stroke', type: 'freedraw', x: 0, y: 0, width: 5, height: 5, version: 1 }
    ])
    release()
    expect((await drawing).isError).toBeFalsy()
    const ids = (await elements()).map((one) => one.id)
    expect(ids).toContain('stroke')
    expect(ids.length).toBe(3)
    expect((await elements()).every((one) => !one.link)).toBe(true)
  })

  it('refuses bad names and bad shapes in words', async () => {
    expect((await call('canvas_read', { name: '../x' })).text).toContain('Имя холста')
    expect((await call('canvas_read', { name: 'Нет' })).text).toContain('Нет холста')
    await call('canvas_create', { name: 'Узел' })
    expect(
      (await call('canvas_draw', { name: 'Узел', shapes: [{ type: 'image' }] })).text
    ).toContain('не поддерживается')
    expect((await call('canvas_draw', { name: 'Узел' })).ok).toBe(false)
  })
})

describe('lastInOrder (review T107)', () => {
  it('takes the element whose order key sorts last, deleted ones too', () => {
    const list = [
      { id: 'a', index: 'a0' },
      { id: 'b', index: 'a2', isDeleted: true },
      { id: 'c', index: 'a1' },
      { id: 'd' }
    ]
    expect(lastInOrder(list)?.id).toBe('b')
    expect(lastInOrder([{ id: 'x' }])).toBeUndefined()
  })
})
