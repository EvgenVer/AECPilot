// Task T106 on the mock gateway (UR62, AC18 п. 4–5): the agent draws a load diagram on a
// canvas — a Mermaid flowchart turned into Excalidraw shapes by the real hidden helper
// window — the open canvas window shows it at once, «Отправить выделенное агенту» puts
// the picked objects into the project chat, and «Правки агента» → «Отменить» removes the
// drawing whole. Then a change in the canvas window is seen by the board window without
// a reload, and the canvas window maximizes.
//
// The mock starts no MCP client, so the agent's tool call is made from the main process
// (`AEC_E2E_HOOKS`, `exposeAgentToolsForE2e`), through the same `callWorkbenchTool` the
// MCP server uses.

import { readFileSync } from 'node:fs'
import { join } from 'node:path'

import { expect, test, type Page } from '@playwright/test'

import { hideFirstRunSurfaces, mainWindow, openProject, standFixture } from '../lib/app'
import { record } from '../lib/evidence'

test.describe.configure({ mode: 'serial' })

const stand = standFixture({ mode: 'mock', label: 'blocks-t106' })
const NAME = 'Нагрузки Б-1'
const DIAGRAM = [
  'flowchart TD',
  '  q["q = 5 кН/м"] --> B["Балка Б-1"]',
  '  B --> A["Опора А"]',
  '  B --> C["Опора Б"]'
].join('\n')

type Element = { id: string; type: string; text?: string; isDeleted?: boolean }

function alive(): Element[] {
  const file = join(stand.get().projectDir, 'canvases', `${NAME}.excalidraw`)
  const scene = JSON.parse(readFileSync(file, 'utf8')) as { elements: Element[] }
  return scene.elements.filter((element) => !element.isDeleted)
}

function texts(): string[] {
  return alive()
    .map((element) => element.text ?? '')
    .filter(Boolean)
}

let canvas: Page

test('AC18.4 просьба нарисовать схему нагрузок даёт схему на холсте; «Отменить правки агента» убирает её целиком', async () => {
  const page = await mainWindow(stand.get())
  await hideFirstRunSurfaces(page)
  await openProject(stand.get(), page)
  await page.evaluate(() => {
    window.location.hash = '#/aec-tasks'
  })
  await page.getByTestId('canvas-new-name').fill(NAME)
  const opened = stand.get().app.waitForEvent('window')
  await page.getByRole('button', { name: /^(Создать холст|Create a canvas)$/ }).click()
  canvas = await opened
  await expect(canvas.locator('.excalidraw')).toBeVisible({ timeout: 30000 })
  await canvas.getByTestId('canvas-sticker').click()
  await expect.poll(() => alive().length, { timeout: 10000 }).toBe(2)

  // The agent's turn: «нарисуй схему нагрузок» → canvas_draw with Mermaid.
  const result = await stand.get().app.evaluate(
    async (_electron, { name, diagram }) => {
      const call = (globalThis as Record<string, unknown>).__aecAgentTool as (
        tool: string,
        args: unknown,
        words: string
      ) => Promise<{ isError?: boolean; content: { type: string; text?: string }[] }>
      return call('canvas_draw', { name, mermaid: diagram }, 'нарисуй схему нагрузок на балку Б-1')
    },
    { name: NAME, diagram: DIAGRAM }
  )
  expect(result.isError, result.content[0]?.text).toBeFalsy()
  expect(texts()).toEqual(expect.arrayContaining(['q = 5 кН/м', 'Балка Б-1', 'Опора А', 'Опора Б']))
  const drawn = alive().length
  // The hidden helper that drew it has only its own three calls (review T107).
  const helperApi = await stand.get().app.evaluate(async ({ BrowserWindow }) => {
    const helper = BrowserWindow.getAllWindows().find((win) =>
      win.webContents.getURL().includes('win=helper')
    )
    return helper
      ? ((await helper.webContents.executeJavaScript(
          'Object.keys(window.aecpilot ?? {}).sort().join(",")'
        )) as string)
      : null
  })
  expect(helperApi).toBe('canvasHelperDone,canvasHelperReady,onCanvasHelperJob')
  expect(drawn).toBeGreaterThan(8)

  // The open window has the drawing without a reload: everything selected is more than
  // the sticker, and the picked objects go to the project chat.
  await canvas.locator('canvas.interactive').click({ position: { x: 5, y: 5 } })
  await expect
    .poll(
      async () => {
        await canvas.keyboard.press('Control+a')
        return canvas.getByTestId('canvas-send').isEnabled()
      },
      { timeout: 10000 }
    )
    .toBe(true)
  await record(test.info(), canvas)
  const submitsBefore = stand.get().mockOutput().split('MOCK_RPC prompt.submit').length
  await canvas.getByTestId('canvas-send').click()
  await canvas.getByTestId('canvas-send-question').fill('Проверь схему нагрузок')
  await canvas.getByTestId('canvas-send-go').click()
  await expect
    .poll(() => stand.get().mockOutput().split('MOCK_RPC prompt.submit').length, {
      timeout: 15000
    })
    .toBe(submitsBefore + 1)
  expect(stand.get().mockOutput()).toContain("text='Проверь схему нагрузок")
  await expect(canvas.getByTestId('canvas-notice')).toContainText(/отправлено|Sent/)

  // «Правки агента» → the request → «Отменить»: the diagram goes, the sticker stays.
  await canvas.keyboard.press('Escape')
  await canvas.getByTestId('agent-edits').click()
  const request = canvas
    .getByTestId('agent-edits-request')
    .filter({ hasText: 'нарисуй схему нагрузок' })
  await expect(request).toBeVisible({ timeout: 10000 })
  await request.getByTestId('agent-edits-undo').click()
  await expect(canvas.getByTestId('agent-edits-message')).toContainText(/Возвращено: 1|Put back: 1/)
  await expect.poll(() => texts(), { timeout: 10000 }).not.toContain('Балка Б-1')
  expect(alive()).toHaveLength(2)

  // A later save of the window does not bring the drawing back.
  await canvas.getByTestId('agent-edits').click()
  await canvas.getByTestId('canvas-sticker').click()
  await expect.poll(() => alive().length, { timeout: 10000 }).toBe(4)
  expect(texts()).not.toContain('Балка Б-1')
  await record(test.info(), canvas)
})

test('AC18.5 правка в окне холста сразу видна в окне доски; окно холста разворачивается', async () => {
  const page = await mainWindow(stand.get())
  await page.evaluate(async () => {
    const reply = await window.aecpilot.tasksCreate({ title: 'Расчёт балки Б-1' })
    if (!reply.ok) throw new Error(reply.error)
  })
  const opened = stand.get().app.waitForEvent('window')
  await page.getByTestId('open-board').click()
  const board = await opened
  await expect(board.getByTestId('board')).toBeVisible({ timeout: 30000 })
  await board.getByTestId('card').filter({ hasText: 'Расчёт балки Б-1' }).click()
  await expect(board.getByTestId('card-canvas-link')).toHaveCount(0)

  // In the canvas window the task becomes a live card; the board's card says so at once.
  const id = await page.evaluate(async () => {
    const reply = await window.aecpilot.tasksSnapshot()
    if (!reply.ok) throw new Error(reply.error)
    return reply.value.tasks.find((task) => task.title === 'Расчёт балки Б-1')!.id
  })
  await canvas.getByTestId('canvas-task-card').selectOption(id)
  await expect(board.getByTestId('card-canvas-link')).toHaveCount(1, { timeout: 10000 })
  await expect(board.getByTestId('card-canvas-link')).toContainText(NAME)

  // The canvas window is a window of its own: it maximizes (a second screen is checked
  // by hand — the test machine has one).
  const canvasWindow = (action: 'maximize' | 'state') =>
    stand.get().app.evaluate(
      ({ BrowserWindow }, { title, action }) => {
        const win = BrowserWindow.getAllWindows().find((one) => one.getTitle().includes(title))
        if (action === 'maximize') win?.maximize()
        return win?.isMaximized() ?? null
      },
      { title: NAME, action }
    )
  await canvasWindow('maximize')
  // Windows reports the new state after its animation, so wait for it instead of a fixed pause.
  await expect.poll(() => canvasWindow('state'), { timeout: 10000 }).toBe(true)
  await record(test.info(), board)
})
