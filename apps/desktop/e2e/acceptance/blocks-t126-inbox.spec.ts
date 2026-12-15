// Task T126 (UR69): a routine made in the window reports to the Inbox, the count appears in the
// left bar, and a reply turns the result into an ordinary chat. The core's half of the same path
// (filing the run, accepting the reply) is proved on the real core by `runtime/inbox-probe.mjs`.

import { expect, test, type Page } from '@playwright/test'

import { hideFirstRunSurfaces, mainWindow, openProject, send, standFixture } from '../lib/app'
import { record } from '../lib/evidence'

test.describe.configure({ mode: 'serial' })

const stand = standFixture({ mode: 'mock', label: 'blocks-t126-inbox' })
const ROUTINE = 'Утренняя сводка'
const RESULT = 'Со вчера появилось два новых листа'

let opened = false

async function ui(): Promise<Page> {
  const page = await mainWindow(stand.get())
  await hideFirstRunSurfaces(page)
  if (!opened) {
    await openProject(stand.get(), page)
    opened = true
  }
  return page
}

const section = (page: Page, name: RegExp) =>
  page.locator('[data-slot="portal-nav"], nav, aside').getByRole('button', { name }).first()

test('T126.1 рутина из окна без выбранного адресата уходит во «Входящие»', async () => {
  const page = await ui()
  // Окно объявило себя локальным: без этого ядро отвечает на результат отказом.
  expect(stand.get().mockOutput()).toContain('MOCK_DESKTOP_LOCAL')

  await section(page, /^Регулярные задачи/).click()
  await page
    .getByRole('button', { name: /Новая регулярная задача/ })
    .first()
    .click()
  const sheet = page.getByRole('dialog').last()
  await expect(sheet).toBeVisible()
  const name = sheet.locator('#routine-name')
  if (!(await name.isVisible()))
    await sheet
      .getByText(/С нуля|Пустая/)
      .first()
      .click()
  await name.fill(ROUTINE)
  await sheet.locator('#routine-instruction').fill('Что изменилось в папке проекта?')
  await sheet.getByRole('combobox', { name: 'Частота' }).click()
  await page.getByRole('option', { name: 'Каждый день' }).click()
  await expect(sheet.getByText('Входящие', { exact: true })).toBeVisible()
  await expect(sheet.getByText(/Новая задача пришлёт результаты во «Входящие»/)).toBeVisible()
  await record(test.info(), page)
  await sheet.locator('button[type="submit"]').click()
  await stand.get().waitForMockLine(/MOCK_CRON create deliver=inbox/, 15000)
})

test('T126.2 результат — во «Входящих», со счётчиком; ответ делает его чатом', async () => {
  const page = await ui()
  await page.getByRole('button', { name: 'Запустить сейчас' }).first().click()
  const inbox = section(page, /^Входящие/)
  await expect(inbox).toContainText('1', { timeout: 30000 })
  await inbox.click()
  const row = page.locator('.inbox-page').getByRole('button', { name: new RegExp(ROUTINE) })
  await expect(row).toContainText(RESULT)
  await record(test.info(), page)

  await row.click()
  await expect(page.getByText(RESULT).last()).toBeVisible({ timeout: 30000 })
  await send(page, 'say: Это КЖ-12 и КЖ-13')
  await stand.get().waitForMockLine(/MOCK_RPC prompt\.submit .*local-inbox-1/, 30000)
  await expect(page.getByText('Это КЖ-12 и КЖ-13').last()).toBeVisible({ timeout: 30000 })
  await expect(inbox).not.toContainText('1')
  await record(test.info(), page)
})
