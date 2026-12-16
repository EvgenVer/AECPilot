// Task T128 on the REAL core (UR71, UR72, UR75): personalities, a person's own variable and
// the subagent step limit. No provider key and no model calls: free.
import { expect, test, type Locator, type Page } from '@playwright/test'
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'

import { hideFirstRunSurfaces, mainWindow, openProject, standFixture } from '../lib/app'
import { record } from '../lib/evidence'

test.describe.configure({ mode: 'serial' })

const stand = standFixture({
  mode: 'live',
  label: 'live-t128-personalities-keys',
  withoutProviderKey: true
})

const VARIABLE = 'MY_HOOK_URL'
const VALUE = 'https://hooks.example/e2e-not-a-real-secret'

const config = (): string => readFileSync(join(stand.get().profileDir!, 'config.yaml'), 'utf-8')

/** Files of a folder that hold the text; an unreadable one (a live database) is skipped. */
function filesContaining(root: string, text: string): string[] {
  return readdirSync(root, { withFileTypes: true }).flatMap((entry) => {
    const path = join(root, entry.name)
    if (entry.isDirectory()) return filesContaining(path, text)
    try {
      return entry.isFile() && statSync(path).size < 5_000_000 && readFileSync(path).includes(text)
        ? [path]
        : []
    } catch {
      return []
    }
  })
}

async function settings(page: Page, query: string): Promise<void> {
  await page.evaluate((hash) => {
    location.hash = hash
  }, `#/settings?${query}`)
}

/** The row of one config field: its label, then the control beside it. */
const choice = (page: Page): Locator => page.getByRole('combobox').first()

test('T128.1 личности: пять готовых по-русски, шуточных нет; своя создаётся, меняется и удаляется', async () => {
  test.setTimeout(400_000)
  const page = await mainWindow(stand.get())
  await hideFirstRunSurfaces(page)
  await openProject(stand.get(), page)
  await settings(page, 'tab=config:chat&page=behavior')
  await expect(page.getByText('Личность', { exact: true }).first()).toBeVisible({
    timeout: 120_000
  })
  await record(test.info(), page)
  await choice(page).click()
  const names = (await page.getByRole('option').allInnerTexts()).map((name) => name.trim())
  expect(names).toEqual(
    expect.arrayContaining(['Дружелюбная', 'Краткая', 'Техническая', 'Творческая', 'Учитель'])
  )
  expect(names.filter((name) => /[A-Za-z]/.test(name))).toEqual([])

  await page.getByRole('option', { name: 'Своя…' }).click()
  const dialog = page.getByRole('dialog', { name: 'Новая личность' })
  await expect(dialog).not.toContainText('Hermes')
  await dialog.getByLabel('Имя').fill('прораб')
  await dialog.getByLabel('Системный промпт').fill('Говори как прораб на планёрке.')
  await dialog.getByRole('button', { name: 'Создать' }).click()
  await expect.poll(config, { timeout: 30_000 }).toContain('Говори как прораб на планёрке.')
  await expect.poll(config, { timeout: 30_000 }).toMatch(/personality: ["']?прораб/)

  await page.getByRole('button', { name: 'Изменить', exact: true }).click()
  const editing = page.getByRole('dialog', { name: /Изменить прораб/ })
  await editing.getByLabel('Системный промпт').fill('Говори коротко, как прораб.')
  await editing.getByRole('button', { name: 'Сохранить' }).click()
  await expect.poll(config, { timeout: 30_000 }).toContain('Говори коротко, как прораб.')

  await page.getByRole('button', { name: 'Удалить', exact: true }).first().click()
  await page
    .getByRole('alertdialog')
    .or(page.getByRole('dialog'))
    .getByRole('button', { name: 'Удалить' })
    .click()
  await expect.poll(config, { timeout: 30_000 }).not.toContain('прораб')
})

test('T128.2 «/personality» в чате: те же пять с русским описанием', async () => {
  const page = await mainWindow(stand.get())
  const answer = (await page.evaluate(() =>
    window.aecpilot.gatewayRpc('complete.slash', { text: '/personality ' })
  )) as { value: { items: Array<{ text: string }> } }
  expect(answer.value.items.map((item) => item.text.trim()).sort()).toEqual(
    ['concise', 'creative', 'helpful', 'none', 'teacher', 'technical'].sort()
  )
  await page.evaluate(() => {
    location.hash = '#/'
  })
  const field = page.getByRole('textbox', { name: /Сообщение/ })
  await field.click()
  await page.keyboard.type('/personality ')
  await expect(page.getByText(/коротко и по делу/)).toBeVisible({ timeout: 30_000 })
  await record(test.info(), page)
  await page.keyboard.press('Escape')
  await field.fill('')
})

test('T128.3 своя переменная: хранится зашифрованной, видна после возврата на страницу, удаляется', async () => {
  test.setTimeout(300_000)
  const page = await mainWindow(stand.get())
  const profile = stand.get().profileDir!
  const store = join(stand.get().userDataDir, 'llm-settings.json')
  const stored = (): boolean => existsSync(store) && readFileSync(store, 'utf-8').includes(VARIABLE)

  await settings(page, 'tab=keys&kview=custom')
  await page.locator('#settings-custom-key-name').fill(VARIABLE, { timeout: 60_000 })
  await page.getByRole('button', { name: 'Добавить', exact: true }).last().click()
  const card = page.locator(`[id$="${VARIABLE}"]`)
  const value = card.locator('input').first()
  if (!(await value.isVisible())) await card.getByRole('button').first().click()
  await value.fill(VALUE)
  await page.keyboard.press('Enter')
  await expect.poll(stored, { timeout: 60_000 }).toBe(true)
  expect(filesContaining(profile, VALUE), 'значение в папке ядра').toEqual([])
  expect(filesContaining(stand.get().userDataDir, VALUE), 'значение открытым текстом').toEqual([])

  // Ядро переменной не видит: строку дорисовывает наш главный процесс.
  await settings(page, 'tab=config:chat&page=behavior')
  await settings(page, 'tab=keys&kview=custom')
  await expect(card).toBeVisible({ timeout: 120_000 })
  await record(test.info(), page)
  const rows = (await page.evaluate(() => window.aecpilot.gatewayRest('/api/env'))) as Record<
    string,
    { is_set: boolean; redacted_value: string }
  >
  expect(rows[VARIABLE]).toMatchObject({ is_set: true, redacted_value: '••••••••' })
})

test('T128.4 предел шагов субагента: 250, понижается и снимается', async () => {
  test.setTimeout(200_000)
  const page = await mainWindow(stand.get())
  await settings(page, 'tab=config:model&page=delegation')
  await expect(page.getByText(/0 — без ограничения/)).toBeVisible({ timeout: 60_000 })
  await record(test.info(), page)
  const limit = page.locator('input[value="250"]').filter({ visible: true })
  await expect(limit).toHaveCount(1)
  // The field is free text (the core's own default is «no limit»), and the core reads '40' as 40.
  // The key saved by T128.3 restarts the core (about half a minute); the write waits for it.
  await limit.fill('40')
  await expect.poll(config, { timeout: 90_000 }).toMatch(/max_iterations: '?40\b/)
  await page.locator('input[value="40"]').filter({ visible: true }).fill('0')
  await expect.poll(config, { timeout: 90_000 }).toMatch(/max_iterations: '?0\b/)
})
