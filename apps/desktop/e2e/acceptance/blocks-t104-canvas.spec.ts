// Task T104 on the mock (UR60, AC18 п. 3): a canvas of the project in its own window —
// Excalidraw 0.18.1 — created from the «Задачи» page, a sticker, a PDF sheet as a
// picture that remembers its file, the canvas file without image bytes in it, and the
// «файл обновлён» mark with «Обновить» after the sheet is replaced.

import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

import { expect, test, type Page } from '@playwright/test'

import { hideFirstRunSurfaces, mainWindow, openProject, standFixture } from '../lib/app'
import { record } from '../lib/evidence'

test.describe.configure({ mode: 'serial' })

const stand = standFixture({ mode: 'mock', label: 'blocks-t104' })
const NAME = 'Узел У-5'

/** A one-page PDF with `label` on it; valid enough for pdf.js. */
function tinyPdf(label: string): Buffer {
  const content = `BT /F1 24 Tf 20 40 Td (${label}) Tj ET`
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 300 100] /Contents 4 0 R ' +
      '/Resources << /Font << /F1 5 0 R >> >> >>',
    `<< /Length ${content.length} >>\nstream\n${content}\nendstream`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>'
  ]
  let body = '%PDF-1.4\n'
  const offsets: number[] = []
  objects.forEach((object, i) => {
    offsets.push(body.length)
    body += `${i + 1} 0 obj\n${object}\nendobj\n`
  })
  const xref = body.length
  body += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`
  for (const offset of offsets) body += `${String(offset).padStart(10, '0')} 00000 n \n`
  body += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`
  return Buffer.from(body, 'latin1')
}

function sceneFile(): string {
  return join(stand.get().projectDir, 'canvases', `${NAME}.excalidraw`)
}

function images(): string[] {
  const dir = join(stand.get().projectDir, 'canvases', `${NAME}.files`)
  return existsSync(dir) ? readdirSync(dir) : []
}

let canvas: Page

test('T104.1 холст создаётся со страницы «Задачи» и открывается в своём окне; стикер', async () => {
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
  await expect(canvas.getByTestId('canvas')).toBeVisible({ timeout: 30000 })
  await expect(canvas.locator('.excalidraw')).toBeVisible({ timeout: 30000 })
  expect(await canvas.title()).toContain(NAME)
  await expect(page.getByTestId('canvas-list')).toContainText(NAME)

  await canvas.getByTestId('canvas-sticker').click()
  await expect
    .poll(() => (existsSync(sceneFile()) ? readFileSync(sceneFile(), 'utf8') : ''), {
      timeout: 10000
    })
    .toContain('"aecKind": "sticker"')
  await record(test.info(), canvas)
})

test('T104.2 лист PDF ложится картинкой; в файле холста нет байтов картинки', async () => {
  const sheet = join(stand.get().projectDir, 'КЖ', 'лист 3.pdf')
  mkdirSync(join(stand.get().projectDir, 'КЖ'), { recursive: true })
  writeFileSync(sheet, tinyPdf('KZh-3 rev 1'))
  await stand.get().app.evaluate(({ dialog }, file) => {
    dialog.showOpenDialog = (async () => ({ canceled: false, filePaths: [file] })) as never
  }, sheet)
  await canvas.getByTestId('canvas-pdf').click()
  await expect(canvas.getByTestId('canvas-notice')).toContainText('лист 3.pdf', {
    timeout: 20000
  })
  await expect.poll(() => images().length, { timeout: 10000 }).toBe(1)
  await expect.poll(() => readFileSync(sceneFile(), 'utf8')).toContain('"aecSource"')
  const json = readFileSync(sceneFile(), 'utf8')
  expect(json).toContain('КЖ/лист 3.pdf')
  expect(json).not.toContain('base64')
  expect(images()[0]).toMatch(/\.png$/)
  await expect(canvas.getByTestId('canvas-stale')).toHaveCount(0)
})

test('AC18.3 после замены PDF новой редакцией видна отметка «файл обновлён»; «Обновить» её снимает', async () => {
  const sheet = join(stand.get().projectDir, 'КЖ', 'лист 3.pdf')
  writeFileSync(sheet, tinyPdf('KZh-3 revision 2, anchorage changed'))
  await expect(canvas.getByTestId('canvas-stale')).toContainText(/файл обновлён|file updated/, {
    timeout: 20000
  })
  await record(test.info(), canvas)
  await canvas.getByTestId('canvas-refresh').click()
  await expect(canvas.getByTestId('canvas-stale')).toHaveCount(0, { timeout: 20000 })
  await expect.poll(() => images().length, { timeout: 10000 }).toBe(2)
})

let taskId = ''

test('AC18.1 на листе обводится узел, комментарий «проверить анкеровку», объект привязан к задаче; живая карточка', async () => {
  const page = await mainWindow(stand.get())
  taskId = await page.evaluate(async () => {
    const reply = await window.aecpilot.tasksCreate({ title: 'Анкеровка узла У-5' })
    if (!reply.ok) throw new Error(reply.error)
    return reply.value.id
  })
  // The node is circled with Excalidraw's own ellipse tool, by mouse.
  await canvas.keyboard.press('Escape')
  const area = (await canvas.locator('canvas.interactive').boundingBox())!
  const cx = area.x + area.width / 2
  const cy = area.y + area.height / 2
  // The tool buttons are radio inputs under their icons.
  await canvas.getByTestId('toolbar-ellipse').check({ force: true })
  await canvas.mouse.move(cx - 60, cy - 30)
  await canvas.mouse.down()
  await canvas.mouse.move(cx + 60, cy + 30, { steps: 6 })
  await canvas.mouse.up()
  await expect(canvas.getByTestId('canvas-object-panel')).toBeVisible()
  await canvas.getByTestId('canvas-comment-input').fill('проверить анкеровку')
  await canvas.getByTestId('canvas-comment-send').click()
  await canvas.getByTestId('canvas-bind').selectOption(taskId)
  await expect(canvas.getByTestId('canvas-bound-task')).toHaveText('Анкеровка узла У-5')
  await expect(canvas.getByTestId('canvas-comment-badge')).toHaveCount(1)
  // The ellipse — not the sheet under it — carries the binding and the comment.
  const ellipse = async (): Promise<Record<string, unknown> | undefined> =>
    (JSON.parse(readFileSync(sceneFile(), 'utf8')).elements as Record<string, unknown>[]).find(
      (element) => element.type === 'ellipse'
    )
  await expect
    .poll(async () => JSON.stringify((await ellipse())?.customData ?? {}), { timeout: 10000 })
    .toContain(`"aecTask":"${taskId}"`)
  expect(JSON.stringify((await ellipse())?.customData)).toContain('проверить анкеровку')

  // The task as a live card: its status follows the task.
  await canvas.keyboard.press('Escape')
  await canvas.getByTestId('canvas-task-card').selectOption(taskId)
  await expect(canvas.getByTestId('canvas-live-card')).toContainText('Анкеровка узла У-5', {
    timeout: 10000
  })
  await page.evaluate(async (id) => {
    await window.aecpilot.tasksUpdate(id, { status: 'review' })
  }, taskId)
  await expect(canvas.getByTestId('canvas-live-status')).toHaveText(/На проверку|Review/)
  await record(test.info(), canvas)
})

test('AC18.2 из карточки задачи открывается этот холст на этом узле', async () => {
  const page = await mainWindow(stand.get())
  // Before: the live card added last is the selected object, and it has no comments.
  await expect(canvas.getByTestId('canvas-comments')).not.toContainText('проверить анкеровку')
  await page.evaluate(() => {
    window.location.hash = '#/aec-tasks'
  })
  const opened = stand.get().app.waitForEvent('window')
  await page.getByTestId('open-board').click()
  const board = await opened
  await expect(board.getByTestId('board')).toBeVisible({ timeout: 30000 })
  await board.getByTestId('card').filter({ hasText: 'Анкеровка узла У-5' }).click()
  await expect(board.getByTestId('card-canvas-link')).toHaveCount(2, { timeout: 10000 })
  await board
    .getByTestId('card-canvas-link')
    .filter({ hasText: /привязанный объект|bound object/ })
    .click()
  await expect(canvas.getByTestId('canvas-object-panel')).toBeVisible({ timeout: 10000 })
  await expect(canvas.getByTestId('canvas-comments')).toContainText('проверить анкеровку')
  await expect(canvas.getByTestId('canvas-bound-task')).toHaveText('Анкеровка узла У-5')
  await record(test.info(), canvas)
})
