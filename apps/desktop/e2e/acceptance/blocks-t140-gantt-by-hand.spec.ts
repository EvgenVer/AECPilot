// Tasks T140, T141, T160 and T161 on the mock (UR59, UR88): a plan built by hand on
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

/** Shows the plan with room on both sides, whatever day of the week the test runs on. */
async function showPlan(): Promise<void> {
  await gantt.getByTestId('gantt-chart').evaluate(
    (chart, [start, day]) => {
      let box: HTMLElement | null = chart.parentElement
      while (box && !/auto|scroll/.test(getComputedStyle(box).overflowX)) box = box.parentElement
      const from = chart.getAttribute('data-from')!
      box!.scrollLeft =
        ((Date.parse(String(start)) - Date.parse(from)) / 86_400_000 - 4) * Number(day)
    },
    [START, DAY] as const
  )
}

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
  await showPlan()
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
  await showPlan()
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
  await showPlan()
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
  await showPlan()
  await part('gantt-bar', ids.loads).hover()
  await drag(await centre('gantt-link-handle', ids.loads), await centre('gantt-bar', ids.slab))
  await expect(gantt.getByTestId('gantt-link')).toHaveCount(1)
  // The waiting task moved behind the one it waits for, as long as it was.
  await expect.poll(() => inFile(ids.slab, 'start')).toBe(plus(START, 4))
  expect(inFile(ids.slab, 'due')).toBe(plus(START, 6))

  await showPlan()
  await part('gantt-bar', ids.slab).hover()
  await drag(await centre('gantt-link-handle', ids.slab), await centre('gantt-bar', ids.loads))
  await expect(gantt.getByRole('alert')).toContainText('уже ждёт её')
  await expect(gantt.getByTestId('gantt-link')).toHaveCount(1)
})

test('T140.5b a day beside the edge of the window can be aimed at; a rest there scrolls on', async () => {
  const bar = part('gantt-bar', ids.drawings)
  await bar.scrollIntoViewIfNeeded()
  const start = inFile(ids.drawings, 'start')
  const due = inFile(ids.drawings, 'due')
  const from = await centre('gantt-bar', ids.drawings)
  const room = (await gantt.evaluate(() => window.innerWidth)) - 12 - from.x
  const days = Math.floor(room / DAY)
  expect(days).toBeGreaterThan(0)
  const to = { x: from.x + days * DAY, y: from.y }
  await drag(from, to)
  await expect.poll(() => inFile(ids.drawings, 'start')).toBe(plus(start, days))

  await part('gantt-bar', ids.drawings).scrollIntoViewIfNeeded()
  const again = await centre('gantt-bar', ids.drawings)
  const edgeX = (await gantt.evaluate(() => window.innerWidth)) - 12
  await drag(again, { x: edgeX, y: again.y }, () => gantt.waitForTimeout(1500))
  await expect
    .poll(() => inFile(ids.drawings, 'start') > plus(start, days + (edgeX - again.x) / DAY + 3))
    .toBe(true)
  // Back as it was for the checks that follow.
  await gantt.evaluate(([id, from, to]) => window.aecpilot.tasksMove(id, from, to), [
    ids.drawings,
    start,
    due
  ] as const)
  await expect.poll(() => inFile(ids.drawings, 'start')).toBe(start)
})

const head = (column: string) => gantt.locator(`[data-testid=gantt-column][data-column=${column}]`)
const edge = (column: string) => gantt.locator(`[data-testid=gantt-resize][data-column=${column}]`)
const widthOf = async (column: string): Promise<number> => (await head(column).boundingBox())!.width

test('T140.6 a long name is read whole; its column is widened with the mouse and stays so', async () => {
  const row = part('gantt-row', ids.slab)
  const title = row.getByTestId('gantt-title')
  const cut = (): Promise<boolean> =>
    title.evaluate(
      (one) => one.scrollWidth > one.clientWidth || one.scrollHeight > one.clientHeight
    )
  const rowHeight = async (): Promise<number> => (await row.boundingBox())!.height
  expect(await cut()).toBe(false)
  const tall = await rowHeight()
  expect(tall).toBeGreaterThan(40)
  // The bar stays in the middle of its taller row.
  const bar = await centre('gantt-bar', ids.slab)
  const box = (await row.boundingBox())!
  expect(Math.abs(bar.y - box.y - box.height / 2)).toBeLessThan(2)

  const before = await widthOf('title')
  const grip = (await edge('title').boundingBox())!
  const from = { x: grip.x + grip.width / 2, y: grip.y + 20 }
  await drag(from, { x: from.x + 120, y: from.y })
  await expect.poll(() => widthOf('title')).toBeCloseTo(before + 120, 0)
  // A double click fits the longest name on one line.
  await edge('title').dblclick()
  await expect.poll(rowHeight).toBeLessThan(40)
  expect(await cut()).toBe(false)
  const kept = await widthOf('title')
  await gantt.reload()
  await expect(title).toBeVisible()
  expect(await widthOf('title')).toBe(kept)
  await shot('t140-built')
})

test('T160.1 columns are switched on, widened and carried to another place', async () => {
  await gantt.getByTestId('gantt-columns').click()
  const menu = gantt.getByTestId('gantt-columns-menu')
  await menu.getByRole('button', { name: 'Вернуть исходный вид' }).click()
  for (const id of ['duration', 'status', 'progress']) {
    await menu.locator(`[data-column=${id}]`).check()
  }
  await gantt.keyboard.press('Escape')
  const order = (): Promise<(string | null)[]> =>
    gantt
      .getByTestId('gantt-column')
      .evaluateAll((all) => all.map((one) => one.getAttribute('data-column')))
  expect(await order()).toEqual([
    'title',
    'assignee',
    'start',
    'due',
    'duration',
    'status',
    'progress'
  ])
  const before = await widthOf('assignee')
  const grip = (await edge('assignee').boundingBox())!
  await drag({ x: grip.x + 4, y: grip.y + 20 }, { x: grip.x + 64, y: grip.y + 20 })
  await expect.poll(() => widthOf('assignee')).toBeCloseTo(before + 60, 0)

  const start = (await head('start').boundingBox())!
  const assignee = (await head('assignee').boundingBox())!
  await drag({ x: start.x + 20, y: start.y + 20 }, { x: assignee.x + 20, y: assignee.y + 20 })
  expect((await order()).slice(0, 4)).toEqual(['title', 'start', 'assignee', 'due'])
  await gantt.reload()
  await expect(gantt.getByTestId('gantt-row')).toHaveCount(3)
  expect((await order()).slice(0, 4)).toEqual(['title', 'start', 'assignee', 'due'])
  await shot('t160-columns')
})

test('T160.2 a cell changes the card: dates, days, status, progress and the name', async () => {
  const cell = (task: string, name: string) =>
    part('gantt-row', task).getByTestId(`gantt-cell-${name}`)
  const { start, due } = { start: inFile(ids.drawings, 'start'), due: inFile(ids.drawings, 'due') }
  await cell(ids.drawings, 'duration').fill('4')
  await cell(ids.drawings, 'duration').press('Enter')
  await expect.poll(() => inFile(ids.drawings, 'due')).toBe(plus(start, 3))
  expect(due).toBe(start)

  // A start past the due date moves the whole task.
  await cell(ids.drawings, 'start').fill(plus(start, 7))
  await cell(ids.drawings, 'start').press('Enter')
  await expect.poll(() => inFile(ids.drawings, 'start')).toBe(plus(start, 7))
  expect(inFile(ids.drawings, 'due')).toBe(plus(start, 10))
  await expect(part('gantt-bar', ids.drawings)).toHaveAttribute('data-start', plus(start, 7))

  await cell(ids.drawings, 'progress').fill('40')
  await cell(ids.drawings, 'progress').press('Enter')
  await expect.poll(() => inFile(ids.drawings, 'progress')).toBe('40')
  const status = await cell(ids.drawings, 'status').locator('option').nth(1).getAttribute('value')
  await cell(ids.drawings, 'status').selectOption(status!)
  await expect.poll(() => inFile(ids.drawings, 'status')).toBe(status!)

  const row = part('gantt-row', ids.drawings)
  await row.hover()
  await row.getByTestId('gantt-rename').click()
  await gantt.getByTestId('gantt-title-input').fill('КР: армирование плиты')
  await gantt.getByTestId('gantt-title-input').press('Enter')
  await expect.poll(() => inFile(ids.drawings, 'title')).toBe('КР: армирование плиты')

  // The card shows the same, and what is changed there comes back to the table.
  await row.getByTestId('gantt-title').click()
  const card = gantt.getByTestId('card-panel')
  await expect(card.getByTestId('card-due-input')).toHaveValue(plus(start, 10))
  await card.getByTestId('card-due-input').fill(plus(start, 9))
  await card.getByTestId('card-due-input').press('Enter')
  await expect(cell(ids.drawings, 'due')).toHaveValue(plus(start, 9))
  await expect(cell(ids.drawings, 'duration')).toHaveValue('3')
  await shot('t160-cells')
  await card.getByRole('button', { name: 'Закрыть' }).click()
})

const dayWidth = async (): Promise<number> =>
  Number(await gantt.getByTestId('gantt-chart').getAttribute('data-day'))
async function wheel(delta: number, ...keys: string[]): Promise<void> {
  for (const key of keys) await gantt.keyboard.down(key)
  await gantt.mouse.wheel(0, delta)
  for (const key of keys) await gantt.keyboard.up(key)
}

test('T161.1 Ctrl with the wheel scales the timeline under the pointer', async () => {
  // The columns switched on above take most of the window: the bar is outside, and the mark in
  // its row brings the timeline to it.
  await gantt.locator(`[data-testid=gantt-off][data-task="${ids.slab}"]`).click()
  await expect(gantt.locator(`[data-testid=gantt-off][data-task="${ids.slab}"]`)).toHaveCount(0)
  const bar = await centre('gantt-bar', ids.slab)
  await gantt.mouse.move(bar.x, bar.y)
  const before = await dayWidth()
  for (let i = 0; i < 3; i += 1) await wheel(100, 'Control')
  await expect.poll(dayWidth).toBeLessThan(before * 0.75)
  expect(Math.abs((await centre('gantt-bar', ids.slab)).x - bar.x)).toBeLessThan(3)
  for (let i = 0; i < 3; i += 1) await wheel(-100, 'Control')
  await expect.poll(dayWidth).toBeCloseTo(before, 1)
  expect(Math.abs((await centre('gantt-bar', ids.slab)).x - bar.x)).toBeLessThan(3)
})

test('T161.2 an empty place of the timeline drags it, and no task changes', async () => {
  const files = [ids.loads, ids.slab, ids.drawings].map(fileOf)
  const axis = (await gantt.getByTestId('gantt-chart').boundingBox())!
  const bar = await centre('gantt-bar', ids.slab)
  const top = (await gantt.getByTestId('gantt-axis').boundingBox())!
  const from = { x: bar.x, y: top.y + 10 }
  await drag(from, { x: from.x - 90, y: from.y })
  await expect
    .poll(async () => (await gantt.getByTestId('gantt-chart').boundingBox())!.x)
    .toBeCloseTo(axis.x - 90, 0)
  expect([ids.loads, ids.slab, ids.drawings].map(fileOf)).toEqual(files)
})

test('T161.3 the whole window is drawn smaller, and the mouse still hits its days', async () => {
  const name = (await part('gantt-row', ids.slab).getByTestId('gantt-title').boundingBox())!
  await gantt.mouse.move(name.x + 20, name.y + name.height / 2)
  await wheel(100, 'Control')
  await expect(gantt.getByTestId('gantt-window-scale')).not.toHaveText('100 %')
  await gantt.getByTestId('gantt-window-scale').click()
  await expect(gantt.getByTestId('gantt-window-scale')).toHaveText('100 %')
  for (let i = 0; i < 3; i += 1) await gantt.getByTestId('gantt-smaller').click()
  await expect(gantt.getByTestId('gantt-window-scale')).toHaveText('70 %')
  // It still fills the window.
  const surface = (await gantt.getByTestId('gantt').boundingBox())!
  const inner = await gantt.evaluate(() => window.innerHeight)
  expect(Math.abs(surface.height - inner)).toBeLessThan(2)
  await shot('t161-small')

  const due = inFile(ids.drawings, 'due')
  const end = await centre('gantt-bar-end', ids.drawings)
  await drag(end, { x: end.x + 2 * (await dayWidth()) * 0.7, y: end.y })
  await expect.poll(() => inFile(ids.drawings, 'due')).toBe(plus(due, 2))
  const before = await widthOf('title')
  const grip = (await edge('title').boundingBox())!
  await drag({ x: grip.x + 3, y: grip.y + 10 }, { x: grip.x + 53, y: grip.y + 10 })
  await expect.poll(() => widthOf('title')).toBeCloseTo(before + 50, 0)
  await gantt.reload()
  await expect(gantt.getByTestId('gantt-window-scale')).toHaveText('70 %')
  await gantt.getByTestId('gantt-window-scale').click()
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
