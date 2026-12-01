// The README's screenshots (task T116, decision 0028): the app on the mock stand with a
// small structural project — a cited answer in the chat, the task board, the Gantt chart
// and a canvas. Not a check and outside the e2e gate (its own Playwright project); it
// writes the pictures into docs/assets/readme/. Refresh them when a surface changes:
//
//   corepack pnpm -C apps/desktop exec electron-vite build
//   corepack pnpm -C apps/desktop exec playwright test --project=readme

import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { expect, test, type Page } from '@playwright/test'

import {
  addSourceAsUser,
  hideFirstRunSurfaces,
  mainWindow,
  openProject,
  send,
  standFixture
} from '../lib/app'

test.describe.configure({ mode: 'serial' })

// The mock answers this question from the file (mock_gateway.py::demo_answer); set before
// the stand starts so the mock inherits it.
const QUESTION = 'Какая установленная мощность в задании ЭОМ?'
const DEMO_ANSWERS = join(mkdtempSync(join(tmpdir(), 'aecpilot-readme-answers-')), 'answers.json')
process.env.MOCK_DEMO_ANSWERS = DEMO_ANSWERS

const stand = standFixture({ mode: 'mock', label: 'readme-shots' })
const OUT = join(__dirname, '..', '..', '..', '..', 'docs', 'assets', 'readme')
const SIZE = { width: 1360, height: 820 }

async function sized(page: Page): Promise<void> {
  await stand.get().app.evaluate(({ BrowserWindow }, size) => {
    for (const win of BrowserWindow.getAllWindows()) {
      if (win.isVisible() && !win.isMinimized()) win.setContentSize(size.width, size.height)
    }
  }, SIZE)
  await page.waitForTimeout(600)
}

/** `height` cuts the picture short: empty space and the stand's own status line (the mock
 *  model's name, the temporary folder) stay out of it. */
async function shot(page: Page, name: string, height: number): Promise<void> {
  mkdirSync(OUT, { recursive: true })
  await sized(page)
  await page.screenshot({
    path: join(OUT, `${name}.png`),
    clip: { x: 0, y: 0, width: SIZE.width, height }
  })
}

let main: Page

test('chat: an answer with a citation to the file and page', async () => {
  main = await mainWindow(stand.get())
  await hideFirstRunSurfaces(main)
  await openProject(stand.get(), main)
  // A source folder connected the way a person does it; the answer cites it in the
  // format of the aec-qa skill, `[src: <source id>/<path>#p<page>](#cite)`.
  const sources = join(mkdtempSync(join(tmpdir(), 'aecpilot-readme-')), 'Исходные данные')
  const rel = 'ЭОМ/Задание ЭОМ на КР, ред. 2.pdf'
  mkdirSync(join(sources, 'ЭОМ'), { recursive: true })
  writeFileSync(join(sources, rel), '%PDF-1.4\n%%EOF\n')
  await addSourceAsUser(stand.get(), main, sources)
  const sourceId = (await main.evaluate(() => window.aecpilot.listSources())).find(
    (source) => source.root_path === sources
  )!.id
  const cite = (page: number): string => `[src: ${sourceId}/${rel}#p${page}](#cite)`
  writeFileSync(
    DEMO_ANSWERS,
    JSON.stringify({
      [QUESTION]:
        `Установленная мощность по заданию ЭОМ (ред. 2) — **185 кВт** ${cite(4)} ` +
        '«Установленная мощность электроприёмников — 185 кВт».\n\n' +
        `В редакции 1 было 160 кВт — значение изменилось. Нагрузка от щитовой на перекрытие ` +
        `${cite(6)} тоже выросла: стоит пересчитать плиту. Добавить задачу на доску?`
    })
  )
  await send(main, QUESTION)
  await expect(main.getByText('185 кВт').first()).toBeVisible({ timeout: 20000 })
  await shot(main, 'chat', 236)
})

test('board: the project tasks', async () => {
  await main.evaluate(async () => {
    const api = window.aecpilot
    const people = await api.tasksSetPeople([
      { id: 'ivan', name: 'Иван', roles: ['расчёт'], color: '' },
      { id: 'olga', name: 'Ольга', roles: ['чертежи'], color: '' }
    ])
    if (!people.ok) throw new Error(people.error)
    const make = async (input: Record<string, unknown>): Promise<string> => {
      const reply = await api.tasksCreate(input)
      if (!reply.ok) throw new Error(reply.error)
      return reply.value.id
    }
    const loads = await make({
      title: 'Сбор нагрузок',
      status: 'done',
      timeEstimate: 16,
      tags: ['расчёт'],
      assignees: ['ivan']
    })
    const frame = await make({
      title: 'Расчёт рамы',
      status: 'in-progress',
      timeEstimate: 24,
      tags: ['расчёт'],
      assignees: ['ivan'],
      dependencies: [loads]
    })
    const slab = await make({
      title: 'Пересчёт плиты под щитовой (ЭОМ ред. 2)',
      priority: 'high',
      timeEstimate: 16,
      tags: ['расчёт'],
      dependencies: [loads]
    })
    const node = await make({
      title: 'Узел У-5: анкеровка',
      status: 'review',
      timeEstimate: 8,
      tags: ['чертежи'],
      assignees: ['olga']
    })
    const drawings = await make({
      title: 'Чертежи рамы, листы 3–7',
      timeEstimate: 24,
      tags: ['чертежи'],
      assignees: ['olga'],
      dependencies: [frame, node]
    })
    await make({ title: 'Выдача раздела КР', type: 'milestone', dependencies: [drawings, slab] })
  })
  await main.evaluate(() => {
    window.location.hash = '#/aec-tasks'
  })
  const opened = stand.get().app.waitForEvent('window')
  await main.getByTestId('open-board').click()
  const board = await opened
  await expect(board.getByTestId('board')).toBeVisible({ timeout: 30000 })
  await shot(board, 'board', 280)
  await board.close()
})

test('gantt: the plan laid out by the program', async () => {
  const opened = stand.get().app.waitForEvent('window')
  await main.getByTestId('open-gantt').click()
  const gantt = await opened
  await expect(gantt.getByTestId('gantt')).toBeVisible({ timeout: 30000 })
  await gantt.getByTestId('gantt-plan-open').click()
  await gantt.getByTestId('gantt-plan-panel').locator('input[type=date]').fill('2026-12-07')
  await gantt.getByTestId('gantt-plan-run').click()
  await expect(gantt.getByTestId('gantt-draft')).toBeVisible({ timeout: 15000 })
  await shot(gantt, 'gantt', 370)
  await gantt.close()
})

test('canvas: a sheet with a sticker', async () => {
  await main.getByTestId('canvas-new-name').fill('Узел У-5')
  const opened = stand.get().app.waitForEvent('window')
  await main.getByRole('button', { name: /^(Создать холст|Create a canvas)$/ }).click()
  const canvas = await opened
  await expect(canvas.locator('.excalidraw')).toBeVisible({ timeout: 30000 })
  await canvas.getByTestId('canvas-sticker').click()
  await canvas.waitForTimeout(800)
  await shot(canvas, 'canvas', 620)
  await canvas.close()
})
