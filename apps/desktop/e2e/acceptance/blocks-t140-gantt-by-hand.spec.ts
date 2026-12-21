// Tasks T140 and T141 on the mock (UR59, the addition of 2026-12-18): a plan built by hand on
// the Gantt chart with the mouse — tasks without dates and without people — and counted by
// the program when the project has no people at all. Every date is checked in the task file.

import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

import { expect, test, type Page } from '@playwright/test'

import { desktopDir, hideFirstRunSurfaces, mainWindow, openProject, standFixture } from '../lib/app'
import { record } from '../lib/evidence'

test.describe.configure({ mode: 'serial' })

const stand = standFixture({ mode: 'mock', label: 'blocks-t140' })

const LONG = 'КР: расчёт монолитной плиты перекрытия на отметке +3.300 в осях 1–12 / А–Ж'
const DAY = 28
const ids = { loads: '', slab: '', drawings: '' }
let gantt: Page

const shot = (name: string) =>
  gantt.screenshot({ path: join(desktopDir, 'test-results', `${name}.png`) })
const part = (testId: string, task: string) =>
  gantt.locator(`[data-testid=${testId}][data-task="${task}"]`)

function fileOf(task: string): string {
  const dir = join(stand.get().projectDir, 'tasks')
  return readFileSync(
    join(
      dir,
      readdirSync(dir).find((name) => name.startsWith(`${task}-`))!
    ),
    'utf8'
  )
}

/** A field of the task's file in the project, as the person would read it there. */
function inFile(task: string, field: string): string {
  const line = new RegExp(`^${field}:(.*)$`, 'm').exec(fileOf(task))
  return (line?.[1] ?? '').trim().replace(/^['"]|['"]$/g, '')
}

const plus = (date: string, days: number): string =>
  new Date(Date.parse(`${date}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10)

/** The middle of the day `date` on the chart, on the row of `task`. */
async function point(task: string, date: string): Promise<{ x: number; y: number }> {
  const chart = gantt.getByTestId('gantt-chart')
  const box = (await chart.boundingBox())!
  const row = (await part('gantt-row', task).boundingBox())!
  const from = (await chart.getAttribute('data-from'))!
  const days = (Date.parse(date) - Date.parse(from)) / 86_400_000
  return { x: box.x + days * DAY + DAY / 2, y: row.y + row.height / 2 }
}

async function drag(
  from: { x: number; y: number },
  to: { x: number; y: number },
  over?: () => Promise<unknown>
): Promise<void> {
  await gantt.mouse.move(from.x, from.y)
  await gantt.mouse.down()
  await gantt.mouse.move((from.x + to.x) / 2, (from.y + to.y) / 2, { steps: 4 })
  await gantt.mouse.move(to.x, to.y, { steps: 4 })
  await over?.()
  await gantt.mouse.up()
}

async function centre(testId: string, task: string): Promise<{ x: number; y: number }> {
  const box = (await part(testId, task).boundingBox())!
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 }
}

/** A Monday a week or more ahead: no weekend gets in the way of the counting. */
function monday(): string {
  let date = plus(new Date().toISOString().slice(0, 10), 7)
  while (new Date(`${date}T00:00:00Z`).getUTCDay() !== 1) date = plus(date, 1)
  return date
}
const START = monday()

test('T140.1 every task is on the chart; one without dates says so and how to set them', async () => {
  const page = await mainWindow(stand.get())
  await hideFirstRunSurfaces(page)
  await openProject(stand.get(), page)
  Object.assign(
    ids,
    await page.evaluate(async (long) => {
      const make = async (input: Record<string, unknown>): Promise<string> => {
        const reply = await window.aecpilot.tasksCreate(input)
        if (!reply.ok) throw new Error(reply.error)
        return reply.value.id
      }
      return {
        loads: await make({ title: 'КР: сбор нагрузок' }),
        slab: await make({ title: long }),
        drawings: await make({ title: 'КР: чертежи плиты' })
      }
    }, LONG)
  )
  await page.evaluate(() => {
    window.location.hash = '#/aec-tasks'
  })
  const opened = stand.get().app.waitForEvent('window')
  await page.getByTestId('open-gantt').click()
  gantt = await opened
  await expect(gantt.getByTestId('gantt')).toBeVisible({ timeout: 30_000 })
  await expect(gantt.getByTestId('gantt-row')).toHaveCount(3)
  await expect(gantt.getByTestId('gantt-no-dates')).toHaveCount(3)
  await expect(gantt.getByTestId('gantt-undated')).toContainText('3')
  await shot('t140-empty')
})

test('T140.2 a click on a day starts the task there, without an assignee', async () => {
  const at = await point(ids.loads, START)
  await gantt.mouse.move(at.x, at.y)
  await expect(gantt.getByTestId('gantt-ghost')).toBeVisible()
  await gantt.mouse.click(at.x, at.y)
  await expect(part('gantt-bar', ids.loads)).toHaveAttribute('data-start', START)
  await expect.poll(() => inFile(ids.loads, 'start')).toBe(START)
  expect(inFile(ids.loads, 'due')).toBe(START)
  await expect(gantt.getByTestId('gantt-no-dates')).toHaveCount(2)
})

test('T140.3 a bar drawn across the row, a name dragged onto the timeline', async () => {
  await drag(await point(ids.slab, plus(START, 1)), await point(ids.slab, plus(START, 3)))
  await expect.poll(() => inFile(ids.slab, 'due')).toBe(plus(START, 3))
  expect(inFile(ids.slab, 'start')).toBe(plus(START, 1))

  const name = (await part('gantt-row', ids.drawings).getByTestId('gantt-title').boundingBox())!
  await drag(
    { x: name.x + 20, y: name.y + name.height / 2 },
    await point(ids.drawings, plus(START, 2)),
    () => shot('t140-drop')
  )
  await expect.poll(() => inFile(ids.drawings, 'start')).toBe(plus(START, 2))
  await expect(gantt.getByTestId('gantt-undated')).toHaveCount(0)
  // A drag is not a click: no card opened over the chart.
  await expect(gantt.getByTestId('card-panel')).toHaveCount(0)
})

test('T140.4 the bar is moved by the middle and stretched at both edges', async () => {
  const days = (from: { x: number; y: number }, n: number): { x: number; y: number } => ({
    x: from.x + n * DAY,
    y: from.y
  })
  const end = await centre('gantt-bar-end', ids.loads)
  await drag(end, days(end, 2))
  await expect.poll(() => inFile(ids.loads, 'due')).toBe(plus(START, 2))
  expect(inFile(ids.loads, 'start')).toBe(START)

  const start = await centre('gantt-bar-start', ids.loads)
  await drag(start, days(start, -3))
  await expect.poll(() => inFile(ids.loads, 'start')).toBe(plus(START, -3))

  const middle = await centre('gantt-bar', ids.loads)
  await drag(middle, days(middle, 1))
  await expect.poll(() => inFile(ids.loads, 'start')).toBe(plus(START, -2))
  expect(inFile(ids.loads, 'due')).toBe(plus(START, 3))
  await expect(gantt.getByTestId('gantt-notice')).toContainText('КР: сбор нагрузок')

  // Escape leaves the dates as they were.
  const again = await centre('gantt-bar', ids.loads)
  await gantt.mouse.move(again.x, again.y)
  await gantt.mouse.down()
  await gantt.mouse.move(again.x + 5 * DAY, again.y, { steps: 4 })
  await gantt.keyboard.press('Escape')
  await gantt.mouse.up()
  await expect(part('gantt-bar', ids.loads)).toHaveAttribute('data-start', plus(START, -2))
  expect(inFile(ids.loads, 'start')).toBe(plus(START, -2))
})

test('T140.4b a task added by another window during a drag does not shift the date', async () => {
  const main = await mainWindow(stand.get())
  const before = inFile(ids.loads, 'start')
  const axis = await gantt.getByTestId('gantt-chart').getAttribute('data-from')
  // The middle of an even number of days is the edge between two: step off it.
  const middle = await centre('gantt-bar', ids.loads)
  const bar = { x: middle.x + 2, y: middle.y }
  let early = ''
  await drag(bar, { x: bar.x + 2 * DAY, y: bar.y }, async () => {
    early = await main.evaluate(
      async (start) => {
        const reply = await window.aecpilot.tasksCreate({ title: 'Ранняя', start, due: start })
        if (!reply.ok) throw new Error(reply.error)
        return reply.value.id
      },
      plus(START, -40)
    )
    await expect(part('gantt-row', early)).toBeAttached()
    await expect(gantt.getByTestId('gantt-chart')).not.toHaveAttribute('data-from', axis!)
  })
  await expect.poll(() => inFile(ids.loads, 'start')).toBe(plus(before, 2))
  // Back as it was for the checks that follow.
  await main.evaluate((id) => window.aecpilot.tasksRemove(id), early)
  await expect(gantt.getByTestId('gantt-row')).toHaveCount(3)
  const now = await centre('gantt-bar', ids.loads)
  const moved = { x: now.x + 2, y: now.y }
  await drag(moved, { x: moved.x - 2 * DAY, y: moved.y })
  await expect.poll(() => inFile(ids.loads, 'start')).toBe(before)
})

test('T140.4c a click on a bar opens the card of its task', async () => {
  const bar = await centre('gantt-bar', ids.loads)
  await gantt.mouse.click(bar.x, bar.y)
  await expect(gantt.getByTestId('card-panel')).toBeVisible()
  await gantt.getByTestId('card-panel').getByRole('button', { name: 'Закрыть' }).click()
  await expect(gantt.getByTestId('card-panel')).toHaveCount(0)
})

test('T140.5 an arrow drawn from a bar to a task makes it wait; a circle is refused', async () => {
  await part('gantt-bar', ids.loads).hover()
  await drag(await centre('gantt-link-handle', ids.loads), await centre('gantt-bar', ids.slab))
  await expect(gantt.getByTestId('gantt-link')).toHaveCount(1)
  // The waiting task moved behind the one it waits for, as long as it was.
  await expect.poll(() => inFile(ids.slab, 'start')).toBe(plus(START, 4))
  expect(inFile(ids.slab, 'due')).toBe(plus(START, 6))

  await part('gantt-bar', ids.slab).hover()
  await drag(await centre('gantt-link-handle', ids.slab), await centre('gantt-bar', ids.loads))
  await expect(gantt.getByRole('alert')).toContainText('уже ждёт её')
  await expect(gantt.getByTestId('gantt-link')).toHaveCount(1)
})

test('T140.6 the column of tasks is widened with the mouse and stays so', async () => {
  const title = part('gantt-row', ids.slab).getByTestId('gantt-title')
  const cut = (): Promise<boolean> => title.evaluate((one) => one.scrollWidth > one.clientWidth)
  expect(await cut()).toBe(true)
  const edge = (await gantt.getByTestId('gantt-resize').boundingBox())!
  const from = { x: edge.x + edge.width / 2, y: edge.y + 20 }
  await drag(from, { x: from.x + 120, y: from.y })
  const width = async (): Promise<number> => (await title.boundingBox())!.width
  const wide = await width()
  await gantt.getByTestId('gantt-resize').dblclick()
  expect(await cut()).toBe(false)
  expect(await width()).toBeGreaterThan(wide)
  const kept = await width()
  await gantt.reload()
  await expect(title).toBeVisible()
  expect(await width()).toBe(kept)
  expect(await title.getAttribute('title')).toBe(LONG)
  await shot('t140-built')
})

test('T140.7 an assignee is chosen in the row; a task is added from the chart', async () => {
  await part('gantt-row', ids.slab).getByTestId('gantt-assign').click()
  await gantt.getByTestId('gantt-assign-menu').getByRole('button').click()
  await gantt.getByTestId('person-new-name').fill('Иван')
  await gantt.getByTestId('person-new-name').press('Enter')
  await expect(gantt.getByTestId('person')).toHaveCount(1)
  await part('gantt-row', ids.slab).getByTestId('gantt-assign').click()
  await gantt.getByTestId('gantt-assign-menu').getByText('Иван').click()
  const person = await gantt.evaluate(async () => {
    const reply = await window.aecpilot.tasksSnapshot()
    return reply.ok ? reply.value.people[0].id : ''
  })
  await expect.poll(() => fileOf(ids.slab)).toMatch(new RegExp(`assignees:[^:]*${person}`))
  await expect(part('gantt-row', ids.slab).getByTestId('gantt-assign')).toHaveText('Иван')
  await gantt.keyboard.press('Escape')

  await gantt.getByTestId('gantt-add').click()
  await expect(gantt.getByTestId('gantt-row')).toHaveCount(4)
  await expect(gantt.getByTestId('card-panel')).toBeVisible()
  await shot('t140-card')
  await record(test.info(), gantt)
})

test('T141 «Разложить» works without dates, people and effort; a task left out is explained', async () => {
  // As the owner had it: cards with a title and nothing else.
  const made = await gantt.evaluate(async () => {
    const api = window.aecpilot
    const snapshot = await api.tasksSnapshot()
    if (!snapshot.ok) throw new Error(snapshot.error)
    for (const task of snapshot.value.tasks) await api.tasksRemove(task.id)
    await api.tasksSetPeople([])
    const ids: string[] = []
    for (const title of ['Первая', 'Вторая', 'Третья', 'По кругу А', 'По кругу Б']) {
      const reply = await api.tasksCreate({ title })
      if (!reply.ok) throw new Error(reply.error)
      ids.push(reply.value.id)
    }
    await api.tasksUpdate(ids[3], { dependencies: [ids[4]] })
    await api.tasksUpdate(ids[4], { dependencies: [ids[3]] })
    return ids
  })
  await expect(gantt.getByTestId('gantt-row')).toHaveCount(5)
  await expect(gantt.getByTestId('gantt-bar')).toHaveCount(0)

  await gantt.getByTestId('gantt-plan-open').click()
  await expect(gantt.getByTestId('gantt-plan-nameless')).toBeVisible()
  await gantt.getByTestId('gantt-plan-panel').locator('input[type=date]').fill(START)
  await shot('t141-panel')
  await gantt.getByTestId('gantt-plan-run').click()
  await expect(gantt.getByTestId('gantt-draft')).toBeVisible({ timeout: 15_000 })
  await expect(gantt.getByTestId('gantt-bar')).toHaveCount(3)
  await expect(gantt.getByTestId('gantt-assumed')).toContainText('3')
  await expect(gantt.getByTestId('gantt-unplaced')).toContainText(
    'По кругу А — зависимости по кругу'
  )
  await expect(gantt.getByTestId('gantt-row-reason')).toHaveCount(2)
  await shot('t141-draft')

  await gantt.getByTestId('gantt-apply').click()
  await expect(gantt.getByTestId('gantt-draft')).toHaveCount(0)
  expect(made.slice(0, 3).map((id) => inFile(id, 'start'))).toEqual([
    START,
    plus(START, 1),
    plus(START, 2)
  ])
  expect(inFile(made[3], 'start')).toBe('')
  await record(test.info(), gantt)
})
