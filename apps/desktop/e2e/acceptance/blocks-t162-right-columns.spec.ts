// Task T162 (UR89, owner's remark 2026-12-29): the two columns to the right of the chat — the
// Overview panel and the project's files — are hidden and shown one without the other, in both
// interface modes, and the choice outlives a restart of the window.
import { expect, test, type Page } from '@playwright/test'

import { hideFirstRunSurfaces, mainWindow, openProject, standFixture } from '../lib/app'

test.describe.configure({ mode: 'serial' })
const stand = standFixture({ mode: 'mock', label: 'blocks-t162' })
let page: Page

const filesTab = () => page.getByRole('tab', { name: /Файлы проекта/ })
const overview = () => page.locator('.portal-overview-name')
const columnButton = () => page.locator('.aec-project-column-toggle')
const panelButton = () =>
  page.getByRole('button', { name: /(Показать|Скрыть) правую панель/ }).first()
const hideColumn = () => page.locator('[data-slot="aec-hide-project-column"]')

async function shows(files: boolean, side: boolean): Promise<void> {
  await expect(filesTab(), 'файлы проекта').toHaveCount(files ? 1 : 0)
  await expect(overview(), 'обзор').toHaveCount(side ? 1 : 0)
  await expect(columnButton()).toHaveAccessibleName(
    files ? 'Скрыть файлы проекта' : 'Показать файлы проекта'
  )
  await expect(panelButton()).toHaveAccessibleName(
    side ? 'Скрыть правую панель' : 'Показать правую панель'
  )
}

async function eachAlone(shot: string): Promise<void> {
  if ((await panelButton().getAttribute('aria-label')) === 'Показать правую панель') {
    await panelButton().click()
  }
  await shows(true, true)
  await page.screenshot({ path: `test-results/t162-${shot}-both.png` })
  // Both columns fit: the close button of the outer one is not cut off by the window.
  await expect(hideColumn()).toBeInViewport({ ratio: 1 })

  await panelButton().click()
  await shows(true, false)
  await panelButton().click()
  await shows(true, true)

  await hideColumn().click()
  await shows(false, true)
  await page.screenshot({ path: `test-results/t162-${shot}-overview.png` })

  await panelButton().click()
  await shows(false, false)
  await columnButton().click()
  await shows(true, false)
  await page.screenshot({ path: `test-results/t162-${shot}-files.png` })
}

test('1. расширенный режим: каждая колонка сворачивается отдельно', async () => {
  page = await mainWindow(stand.get())
  await hideFirstRunSurfaces(page)
  await openProject(stand.get(), page)
  await expect(filesTab()).toHaveCount(1)
  await page.screenshot({ path: 'test-results/t162-start.png' })
  await eachAlone('advanced')
})

test('2. в узкой колонке кнопка не закрывает надпись о регулярных задачах', async () => {
  await panelButton().click()
  const text = page.locator('.portal-overview-routines-empty > .portal-overview-empty')
  const button = page.locator('.portal-overview-routines-empty .portal-overview-new-routine')
  await expect(text).toBeVisible()
  const [a, b] = [(await text.boundingBox())!, (await button.boundingBox())!]
  expect(a.x + a.width <= b.x + 1 || a.y + a.height <= b.y + 1).toBe(true)
  await expect(page.locator('.portal-overview-status-word')).not.toHaveText(/[A-Za-z]/)
})

test('3. кнопка над чатом возвращает колонку', async () => {
  await hideColumn().click()
  await shows(false, true)
  await columnButton().click()
  await shows(true, true)
})

test('4. свёрнутая колонка остаётся свёрнутой после перезапуска окна', async () => {
  await hideColumn().click()
  await page.reload()
  await hideFirstRunSurfaces(page)
  await expect(columnButton()).toBeVisible({ timeout: 60_000 })
  await page.waitForTimeout(3000)
  await expect(filesTab()).toHaveCount(0)
  await columnButton().click()
  await expect(filesTab()).toHaveCount(1)
})

test('5. простой режим: то же', async () => {
  await page.evaluate(() => localStorage.setItem('hermes.desktop.interfaceMode.v1', 'simple'))
  await page.reload()
  await hideFirstRunSurfaces(page)
  await expect(columnButton()).toBeVisible({ timeout: 60_000 })
  await expect(filesTab()).toHaveCount(1)
  await eachAlone('simple')
})
