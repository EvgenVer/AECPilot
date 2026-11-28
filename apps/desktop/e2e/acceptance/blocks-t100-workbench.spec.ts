// Tasks T100–T101 on the mock: the project's board in a window of its own (UR63) and the
// board itself (UR59, AC17 п. 1–2). What is checked is our code — the windows, the task
// service and the files — so the mock gateway is enough.

import { createHash } from 'node:crypto'
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { expect, test, type Page } from '@playwright/test'

import {
  addSourceAsUser,
  hideFirstRunSurfaces,
  mainWindow,
  openProject,
  standFixture
} from '../lib/app'
import { record } from '../lib/evidence'

test.describe.configure({ mode: 'serial' })

const stand = standFixture({ mode: 'mock', label: 'blocks-t100' })

let projectOpened = false

async function ui(): Promise<Page> {
  const page = await mainWindow(stand.get())
  await hideFirstRunSurfaces(page)
  if (!projectOpened) {
    await openProject(stand.get(), page)
    projectOpened = true
  }
  return page
}

async function tasksPage(page: Page): Promise<void> {
  await page.evaluate(() => {
    window.location.hash = '#/aec-tasks'
  })
  await expect(page.getByTestId('tasks-page')).toBeVisible({ timeout: 30000 })
}

/** Opens the board window from the main window's page and waits for its renderer. */
async function openBoard(page: Page): Promise<Page> {
  const app = stand.get().app
  const existing = app.windows().find((win) => win.url().includes('workbench.html'))
  if (existing) return existing
  const opened = app.waitForEvent('window')
  await page.getByTestId('open-board').click()
  const board = await opened
  await expect(board.getByTestId('board')).toBeVisible({ timeout: 30000 })
  return board
}

function taskFiles(): string[] {
  const dir = join(stand.get().projectDir, 'tasks')
  return existsSync(dir) ? readdirSync(dir).filter((name) => name.endsWith('.md')) : []
}

test('T100.1 «Задачи проекта» открывает доску в своём окне, второе нажатие его не множит', async () => {
  const page = await ui()
  await tasksPage(page)
  await expect(page.getByTestId('open-board')).toBeEnabled()
  const board = await openBoard(page)
  expect(board.url()).toContain('win=board')
  expect(await board.title()).toMatch(/доска|board/i)
  await page.getByTestId('open-board').click()
  await page.waitForTimeout(500)
  const boards = stand
    .get()
    .app.windows()
    .filter((win) => win.url().includes('workbench.html'))
  expect(boards).toHaveLength(1)
  await record(test.info(), board)
})

test('T100.2 правка в окне доски сразу видна в главном окне', async () => {
  const page = await ui()
  await tasksPage(page)
  const board = await openBoard(page)
  await board.getByTestId('board-add').click()
  const title = board.getByTestId('card-title')
  await expect(title).toBeVisible()
  await title.fill('Расчёт узла У-5')
  await title.press('Enter')
  await board.getByTestId('card-due-input').fill('2026-12-05')
  await expect(page.getByTestId('tasks-page-list')).toContainText('Расчёт узла У-5', {
    timeout: 10000
  })
  await expect(page.getByTestId('tasks-page-list')).toContainText('2026-12-05')
  await expect(board.getByTestId('card')).toHaveCount(1)
  expect(taskFiles()).toHaveLength(1)
})

test('AC17.1 колонка «На согласовании», карточка перетаскивается в неё; файл и перезапуск', async () => {
  const page = await ui()
  await tasksPage(page)
  const board = await openBoard(page)
  await board.getByRole('button', { name: /^(Колонки|Columns)$/ }).click()
  await board.getByTestId('column-new-name').fill('На согласовании')
  await board.getByTestId('column-new-name').press('Enter')
  const column = board.getByTestId('column-на-согласовании')
  await expect(column).toBeVisible()
  // HTML5 drag and drop: the same events a mouse drag fires, with one DataTransfer.
  const transfer = await board.evaluateHandle(() => new DataTransfer())
  await board.getByTestId('card').first().dispatchEvent('dragstart', { dataTransfer: transfer })
  await column.dispatchEvent('dragover', { dataTransfer: transfer })
  await column.dispatchEvent('drop', { dataTransfer: transfer })
  await expect(column.getByTestId('card')).toHaveCount(1, { timeout: 10000 })
  const [file] = taskFiles()
  expect(readFileSync(join(stand.get().projectDir, 'tasks', file), 'utf8')).toContain(
    'на-согласовании'
  )
  expect(readFileSync(join(stand.get().projectDir, 'tasks', 'board.yaml'), 'utf8')).toContain(
    'На согласовании'
  )

  // After a restart the card is where it was: the service reads the files back.
  await stand.get().relaunch()
  projectOpened = true
  const fresh = await mainWindow(stand.get())
  await hideFirstRunSurfaces(fresh)
  await tasksPage(fresh)
  const again = await openBoard(fresh)
  await expect(again.getByTestId('column-на-согласовании').getByTestId('card')).toHaveCount(1, {
    timeout: 30000
  })
  await record(test.info(), again)
})

test('AC17.2 файл источника вкладывается в карточку и открывается, источник не меняется', async () => {
  const page = await ui()
  const sourceDir = mkdtempSync(join(tmpdir(), 'aec-e2e-source-'))
  mkdirSync(join(sourceDir, 'КЖ'), { recursive: true })
  const sheet = join(sourceDir, 'КЖ', 'узел У-5.pdf')
  writeFileSync(sheet, '%PDF-1.4 e2e sheet\n')
  const hash = (): string => createHash('sha256').update(readFileSync(sheet)).digest('hex')
  const before = hash()
  const added = (await addSourceAsUser(stand.get(), page, sourceDir)) as { ok?: boolean }
  expect(added).toMatchObject({ ok: true })

  await tasksPage(page)
  const board = await openBoard(page)
  await board.getByTestId('card').first().click()
  await stand.get().app.evaluate(({ dialog, shell }, file) => {
    dialog.showOpenDialog = (async () => ({ canceled: false, filePaths: [file] })) as never
    const opened: string[] = []
    ;(globalThis as { __opened?: string[] }).__opened = opened
    shell.openPath = (async (target: string) => {
      opened.push(target)
      return ''
    }) as never
  }, sheet)
  await board.getByRole('button', { name: /^(Приложить файл|Attach a file)$/ }).click()
  const attachment = board.getByTestId('card-attachment')
  await expect(attachment).toContainText('КЖ/узел У-5.pdf')
  await attachment.click()
  await expect
    .poll(() =>
      stand.get().app.evaluate(() => (globalThis as { __opened?: string[] }).__opened ?? [])
    )
    .toEqual([sheet])
  expect(hash(), 'источник не изменился').toBe(before)
  await record(test.info(), board)
})

test('T101 файл не из проекта копируется в проект; пропавший файл помечен; тип и метки пишутся в файл', async () => {
  const page = await ui()
  await tasksPage(page)
  const board = await openBoard(page)
  await board.getByTestId('card').first().click()
  const outsideDir = mkdtempSync(join(tmpdir(), 'aec-e2e-outside-'))
  const outside = join(outsideDir, 'письмо заказчика.txt')
  writeFileSync(outside, 'e2e outside file\n')
  await stand.get().app.evaluate(({ dialog }, file) => {
    dialog.showOpenDialog = (async () => ({ canceled: false, filePaths: [file] })) as never
  }, outside)
  await board.getByRole('button', { name: /^(Приложить файл|Attach a file)$/ }).click()
  const copied = board.getByTestId('card-attachment').filter({ hasText: 'письмо заказчика.txt' })
  await expect(copied).toContainText(/^attachments\//)
  const rel = (await copied.textContent())!.trim()
  const inProject = join(stand.get().projectDir, ...rel.split('/'))
  expect(readFileSync(inProject, 'utf8')).toBe('e2e outside file\n')
  expect(existsSync(outside), 'исходный файл на месте').toBe(true)

  // The copy is deleted outside the program: the card says so instead of a dead link.
  rmSync(inProject)
  await board.getByTestId('card-type').selectOption('milestone')
  await expect(board.getByTestId('card-attachment-missing')).toHaveCount(1, { timeout: 10000 })

  await board.getByTestId('card-tags').fill('КЖ, узлы')
  await board.getByTestId('card-tags').blur()
  await expect
    .poll(() => readFileSync(join(stand.get().projectDir, 'tasks', taskFiles()[0]), 'utf8'))
    .toMatch(/type: "milestone"[\s\S]*tags: \["КЖ", "узлы"\]/)
  await record(test.info(), board)
})
