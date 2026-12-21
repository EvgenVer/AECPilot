// Task T102 (AC17 п. 3–4) on a temporary folder: a plan request becomes the planner's
// input, the draft names who does what and when, «Применить» writes it into the task
// files and leaves a task the person changed after the plan alone; the agent's tool
// returns the draft without touching a card.

import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'

import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import { computeSchedule } from '../../shared/vendor/dotpm/scheduler'

import {
  applyPlan,
  buildPlanInput,
  draftFrom,
  PlanRequestError,
  type PlanRequest
} from './plan-draft'
import { planSchedule } from './plan-pure'
import { TaskService } from './task-service'
import { callWorkbenchTool, type ToolContext } from './workbench-tools'

const HUMAN = { kind: 'human' } as const
const TODAY = '2026-12-07'

let vault: string
let service: TaskService

beforeEach(async () => {
  vault = mkdtempSync(path.join(tmpdir(), 'aec-plan-'))
  service = await TaskService.open({
    vaultPath: vault,
    labels: { untitled: 'Без названия', newTask: 'Новая задача', statuses: { todo: 'К работе' } },
    today: () => TODAY
  })
  await service.setPeople(
    [
      { id: 'ivan', name: 'Иван', roles: ['расчёт'], color: '' },
      { id: 'olga', name: 'Ольга', roles: ['чертежи'], color: '' },
      { id: 'petr', name: 'Пётр', roles: ['расчёт', 'чертежи'], color: '' }
    ],
    HUMAN
  )
})

afterEach(async () => {
  await service.close()
  rmSync(vault, { recursive: true, force: true })
})

async function section(): Promise<Record<string, string>> {
  const loads = await service.create(
    { title: 'Сбор нагрузок', timeEstimate: 16, tags: ['КР', 'расчёт'] },
    HUMAN
  )
  const frame = await service.create(
    { title: 'Расчёт рамы', timeEstimate: 24, dependencies: [loads.id], tags: ['расчёт'] },
    HUMAN
  )
  const dwg = await service.create(
    { title: 'Чертежи рамы', timeEstimate: 16, dependencies: [frame.id], tags: ['чертежи'] },
    HUMAN
  )
  const done = await service.create({ title: 'Изыскания', status: 'done' }, HUMAN)
  return { loads: loads.id, frame: frame.id, dwg: dwg.id, done: done.id }
}

function count(request: PlanRequest = {}) {
  const tasks = service.list()
  const input = buildPlanInput(tasks, service.getPeople(), service.getBoard(), request, TODAY)
  return draftFrom(planSchedule(input), tasks, 'agent', '2026-12-07T10:00:00.000Z', 'разложи')
}

describe('the plan draft', () => {
  it('plans the open tasks on everyone, a label that is a role picks the people', async () => {
    const ids = await section()
    const draft = count()
    expect(draft.items.map((item) => item.taskId).sort()).toEqual(
      [ids.loads, ids.frame, ids.dwg].sort()
    )
    const at = (id: string) => draft.items.find((item) => item.taskId === id)!
    expect(['ivan', 'petr']).toContain(at(ids.frame).personId)
    expect(['olga', 'petr']).toContain(at(ids.dwg).personId)
    expect(at(ids.frame).start > at(ids.loads).due).toBe(true)
    expect(at(ids.dwg).start > at(ids.frame).due).toBe(true)
    expect(draft.unplaced).toEqual([])
  })

  it('without people, dates and effort every open task still gets dates (T141)', async () => {
    await service.setPeople([], HUMAN)
    const first = await service.create({ title: 'Первая' }, HUMAN)
    const second = await service.create({ title: 'Вторая', dependencies: [first.id] }, HUMAN)
    const third = await service.create({ title: 'Третья', assignees: ['agent'] }, HUMAN)
    const draft = count()
    expect(draft.unplaced).toEqual([])
    expect(draft.assumed?.sort()).toEqual([first.id, second.id, third.id].sort())
    expect(draft.parallel).toBe(1)
    // One at a time: three tasks of a day each on three different days, nobody named.
    expect(new Set(draft.items.map((item) => item.start)).size).toBe(3)
    expect(draft.items.every((item) => item.personId === null)).toBe(true)
    const { patches } = applyPlan(draft, service.list(), 'agent')
    for (const one of patches) await service.update(one.id, one.patch, HUMAN)
    expect(service.get(third.id)?.assignees).toEqual(['agent'])
    expect(service.list().every((task) => task.start && task.due)).toBe(true)
  })

  it('without people a wider plan runs tasks side by side (T141)', async () => {
    for (const title of ['А', 'Б', 'В']) await service.create({ title }, HUMAN)
    const draft = count({ peopleIds: [], parallel: 3 })
    expect(new Set(draft.items.map((item) => item.start)).size).toBe(1)
  })

  it('who the task is assigned to keeps it, and their other tasks are not planned over', async () => {
    const set = await service.create({ title: 'Назначена', assignees: ['olga'] }, HUMAN)
    const own = await service.create(
      { title: 'Стоит', assignees: ['olga'], start: TODAY, due: '2026-12-08' },
      HUMAN
    )
    const draft = count({ taskIds: [set.id] })
    expect(draft.items[0]).toMatchObject({ personId: 'olga', start: '2026-12-09' })
    expect(own.start).toBe(TODAY)
  })

  it('a task two people share stays with both; one of a person left out goes to another', async () => {
    const shared = await service.create({ title: 'Вдвоём', assignees: ['olga', 'ivan'] }, HUMAN)
    const other = await service.create({ title: 'Ивана', assignees: ['ivan'] }, HUMAN)
    const draft = count({ taskIds: [shared.id, other.id], peopleIds: ['olga'] })
    const patchOf = (id: string) =>
      applyPlan(draft, service.list(), 'agent').patches.find((one) => one.id === id)?.patch
    expect(patchOf(shared.id)?.assignees).toEqual(['olga', 'ivan'])
    expect(patchOf(other.id)?.assignees).toEqual(['olga'])
  })

  it('a request names unknown things back instead of planning wrong', async () => {
    await section()
    expect(() => count({ taskIds: ['нет-такой'] })).toThrow(PlanRequestError)
    expect(() => count({ peopleIds: ['nobody'] })).toThrow(/unknown person/)
    expect(() => count({ start: '2026-13-01' })).toThrow(/not a date/)
    expect(() => count({ peopleIds: ['ivan'], pins: { x: 'olga' } })).toThrow(/not in the plan/)
  })

  it('«Применить» writes dates and people; a task changed after the plan is left alone', async () => {
    const ids = await section()
    const draft = count()
    await service.update(ids.dwg, { title: 'Чертежи рамы, ред. 2' }, HUMAN)
    const dwgBefore = service.get(ids.dwg)!
    const { patches, stale } = applyPlan(draft, service.list(), 'agent')
    expect(stale).toEqual([ids.dwg])
    for (const one of patches) await service.update(one.id, one.patch, HUMAN)
    const loads = service.get(ids.loads)!
    const planned = draft.items.find((item) => item.taskId === ids.loads)!
    expect(loads).toMatchObject({
      start: planned.start,
      due: planned.due,
      assignees: [planned.personId]
    })
    expect(service.get(ids.dwg)).toMatchObject({
      start: dwgBefore.start,
      due: dwgBefore.due,
      assignees: dwgBefore.assignees
    })
  })

  it('the agent assignee stays on a task the plan gives to a person', async () => {
    const ids = await section()
    await service.update(ids.loads, { assignees: ['olga', 'agent'] }, HUMAN)
    const { patches } = applyPlan(count(), service.list(), 'agent')
    expect(patches.find((one) => one.id === ids.loads)?.patch.assignees).toEqual([
      expect.any(String),
      'agent'
    ])
  })

  it('moving a task moves the tasks waiting on it (dotpm scheduler)', async () => {
    const ids = await section()
    await service.update(ids.loads, { start: '2026-12-07', due: '2026-12-08' }, HUMAN)
    await service.update(ids.frame, { start: '2026-12-09', due: '2026-12-11' }, HUMAN)
    await service.update(ids.loads, { start: '2026-12-10', due: '2026-12-11' }, HUMAN)
    const { patches } = computeSchedule(service.list(), ids.loads, service.getBoard().columns)
    // Both ends are inclusive: the frame keeps its three days and the drawings, which
    // wait on the frame, move after it too.
    expect(patches[0]).toEqual({ taskId: ids.frame, start: '2026-12-12', due: '2026-12-14' })
    expect(patches.map((one) => one.taskId)).toEqual([ids.frame, ids.dwg])
    expect(patches[1].start).toBe('2026-12-15')
  })

  it('the agent tool returns the draft and changes no card', async () => {
    const ids = await section()
    const before = JSON.stringify(service.list())
    const ctx: ToolContext = {
      service: () => service,
      request: () => ({ id: 'req-1', text: 'разложи задачи КР на трёх человек' }),
      confirm: async () => false,
      plan: async (request) => count(request)
    }
    const result = await callWorkbenchTool(
      'plan_schedule',
      { roles: { [ids.loads]: 'расчёт' }, pins: { [ids.dwg]: 'olga' } },
      ctx
    )
    expect(result.isError).toBeFalsy()
    const value = JSON.parse((result.content[0] as { text: string }).text) as {
      tasks: { id: string; person: string }[]
      note: string
    }
    expect(value.tasks.find((one) => one.id === ids.dwg)?.person).toBe('Ольга')
    expect(value.note).toMatch(/черновик|draft/i)
    expect(JSON.stringify(service.list())).toBe(before)

    const bad = await callWorkbenchTool('plan_schedule', { people_ids: ['nobody'] }, ctx)
    expect(bad.isError).toBe(true)
  })
})
