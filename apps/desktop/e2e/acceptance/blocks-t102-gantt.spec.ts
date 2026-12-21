// Task T102 on the mock (AC17 п. 3–4, UR59): the Gantt chart in its own window, the plan
// counted by the program in a worker thread as a draft, «Применить» writing the dates
// into the task files, and a bar moved on the chart moving the tasks waiting on it.
// The agent's tool calls the same planner (`plan_schedule`, Vitest
// `main/workbench/plan-draft.test.ts`); here the person's «Разложить» drives it.

import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

import { expect, test, type Page } from '@playwright/test'

import { hideFirstRunSurfaces, mainWindow, openProject, standFixture } from '../lib/app'
import { record } from '../lib/evidence'

test.describe.configure({ mode: 'serial' })

const stand = standFixture({ mode: 'mock', label: 'blocks-t102' })

let projectOpened = false
const ids: Record<string, string> = {}

async function ui(): Promise<Page> {
  const page = await mainWindow(stand.get())
  await hideFirstRunSurfaces(page)
  if (!projectOpened) {
    await openProject(stand.get(), page)
    projectOpened = true
  }
  return page
}

async function openGantt(page: Page): Promise<Page> {
  const app = stand.get().app
  const existing = app.windows().find((win) => win.url().includes('win=gantt'))
  if (existing) return existing
  await page.evaluate(() => {
    window.location.hash = '#/aec-tasks'
  })
  const opened = app.waitForEvent('window')
  await page.getByTestId('open-gantt').click()
  const gantt = await opened
  await expect(gantt.getByTestId('gantt')).toBeVisible({ timeout: 30000 })
  return gantt
}

interface Snapshot {
  tasks: { id: string; title: string; start: string; due: string; assignees: string[] }[]
  plan: { items: { taskId: string; personId: string | null; start: string; due: string }[] } | null
}

function snapshot(page: Page): Promise<Snapshot> {
  return page.evaluate(async () => {
    const reply = await window.aecpilot.tasksSnapshot()
    if (!reply.ok) throw new Error(reply.error)
    return reply.value as unknown as Snapshot
  })
}

const DAY = 86_400_000
function workdays(from: string, to: string): string[] {
  const out: string[] = []
  for (let t = Date.parse(`${from}T00:00:00Z`); t <= Date.parse(`${to}T00:00:00Z`); t += DAY) {
    const date = new Date(t)
    if (date.getUTCDay() !== 0 && date.getUTCDay() !== 6) out.push(date.toISOString().slice(0, 10))
  }
  return out
}

test('AC17.3 «Разложить» на трёх человек даёт черновик: без наложений, зависимости соблюдены', async () => {
  const page = await ui()
  // The section's tasks and people, as the person (or the agent's tools) would enter them.
  Object.assign(
    ids,
    await page.evaluate(async () => {
      const api = window.aecpilot
      const people = await api.tasksSetPeople([
        { id: 'ivan', name: 'Иван', roles: ['расчёт'], color: '' },
        { id: 'olga', name: 'Ольга', roles: ['чертежи'], color: '' },
        { id: 'petr', name: 'Пётр', roles: ['расчёт', 'чертежи'], color: '' }
      ])
      if (!people.ok) throw new Error(people.error)
      const make = async (input: Record<string, unknown>): Promise<string> => {
        const reply = await api.tasksCreate(input)
        if (!reply.ok) throw new Error(reply.error)
        return reply.value.id
      }
      const loads = await make({ title: 'КР: сбор нагрузок', timeEstimate: 16, tags: ['расчёт'] })
      const frame = await make({
        title: 'КР: расчёт рамы',
        timeEstimate: 24,
        tags: ['расчёт'],
        dependencies: [loads]
      })
      const slab = await make({
        title: 'КР: расчёт плиты',
        timeEstimate: 16,
        tags: ['расчёт'],
        dependencies: [loads]
      })
      const dwg = await make({
        title: 'КР: чертежи рамы',
        timeEstimate: 24,
        tags: ['чертежи'],
        dependencies: [frame]
      })
      const issue = await make({
        title: 'КР: выдача',
        type: 'milestone',
        dependencies: [dwg, slab]
      })
      return { loads, frame, slab, dwg, issue }
    })
  )

  const gantt = await openGantt(page)
  expect(await gantt.title()).toMatch(/Гант|Gantt/)
  await expect(gantt.getByTestId('gantt-row')).toHaveCount(5)
  await gantt.getByTestId('gantt-plan-open').click()
  await gantt.getByTestId('gantt-plan-panel').locator('input[type=date]').fill('2026-12-07')
  await gantt.getByTestId('gantt-plan-run').click()
  await expect(gantt.getByTestId('gantt-draft')).toBeVisible({ timeout: 15000 })
  await expect(gantt.getByTestId('gantt-unplaced')).toHaveCount(0)

  const { plan, tasks } = await snapshot(gantt)
  expect(plan?.items).toHaveLength(5)
  const at = new Map(plan!.items.map((item) => [item.taskId, item]))
  // No person has two tasks on one working day.
  const taken = new Map<string, Set<string>>()
  for (const item of plan!.items) {
    if (!item.personId) continue
    const days = taken.get(item.personId) ?? new Set<string>()
    for (const day of workdays(item.start, item.due)) {
      expect(days.has(day), `${item.personId}: ${day}`).toBe(false)
      days.add(day)
    }
    taken.set(item.personId, days)
  }
  // Every task starts after the tasks it waits on end; roles are kept.
  for (const [task, deps] of [
    [ids.frame, [ids.loads]],
    [ids.slab, [ids.loads]],
    [ids.dwg, [ids.frame]],
    [ids.issue, [ids.dwg, ids.slab]]
  ] as const) {
    for (const dep of deps) expect(at.get(task)!.start > at.get(dep)!.due).toBe(true)
  }
  expect(['ivan', 'petr']).toContain(at.get(ids.frame)!.personId)
  expect(['olga', 'petr']).toContain(at.get(ids.dwg)!.personId)
  // The draft changed no card.
  expect(tasks.every((task) => task.assignees.length === 0)).toBe(true)
  await record(test.info(), gantt)
})

test('AC17.4 «Применить» меняет даты карточек и их файлы', async () => {
  const page = await ui()
  const gantt = await openGantt(page)
  const { plan } = await snapshot(gantt)
  await gantt.getByTestId('gantt-apply').click()
  await expect(gantt.getByTestId('gantt-draft')).toHaveCount(0)
  await expect(gantt.getByTestId('gantt-notice')).toContainText(/5/)
  const { tasks } = await snapshot(gantt)
  for (const item of plan!.items) {
    const task = tasks.find((one) => one.id === item.taskId)!
    expect(task).toMatchObject({ start: item.start, due: item.due })
    if (item.personId) expect(task.assignees).toEqual([item.personId])
  }
  const dir = join(stand.get().projectDir, 'tasks')
  const file = readdirSync(dir).find((name) => name.startsWith(`${ids.frame}-`))!
  const frame = plan!.items.find((item) => item.taskId === ids.frame)!
  expect(readFileSync(join(dir, file), 'utf8')).toContain(frame.due)
  await record(test.info(), gantt)
})

test('UR59 сдвиг полосы на Ганте сдвигает зависимые задачи', async () => {
  const page = await ui()
  const gantt = await openGantt(page)
  const before = await snapshot(gantt)
  const loads = before.tasks.find((one) => one.id === ids.loads)!
  const frame = before.tasks.find((one) => one.id === ids.frame)!
  const bar = gantt.locator(`[data-testid=gantt-bar][data-task="${ids.loads}"]`)
  // The plan of this test starts in the past: its row points to the bar (T140).
  const away = gantt.locator(`[data-testid=gantt-off][data-task="${ids.loads}"]`)
  if (await away.count()) await away.click()
  const box = (await bar.boundingBox())!
  // Five days to the right: the bar is dragged by its middle (its edges stretch it, T140).
  await gantt.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
  await gantt.mouse.down()
  await gantt.mouse.move(box.x + box.width / 2 + 5 * 28, box.y + box.height / 2, { steps: 8 })
  await gantt.mouse.up()
  // The notice of this move, not the one «Применить» left above.
  await expect(gantt.getByTestId('gantt-notice')).toContainText(/Зависимые|waiting on it/, {
    timeout: 10000
  })
  const after = await snapshot(gantt)
  const moved = after.tasks.find((one) => one.id === ids.loads)!
  expect(moved.start > loads.start).toBe(true)
  const frameAfter = after.tasks.find((one) => one.id === ids.frame)!
  expect(frameAfter.start > moved.due).toBe(true)
  expect(frameAfter.start > frame.start).toBe(true)
  await record(test.info(), gantt)
})
