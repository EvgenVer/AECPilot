// Task T130 (UR76) on the REAL core: a Claude Code and a Codex chat are found, previewed and
// continued in our window; the folders of those programs are only read. The samples live in a
// temporary folder (`CLAUDE_CONFIG_DIR`, `CODEX_HOME`), so the owner's own chats are never
// opened. No provider key and no model calls: free.
import { expect, test, type Page } from '@playwright/test'
import {
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { hideFirstRunSurfaces, mainWindow, openProject, standFixture } from '../lib/app'
import { record } from '../lib/evidence'

test.describe.configure({ mode: 'serial' })

const samples = mkdtempSync(join(tmpdir(), 'aecpilot-e2e-chats-'))
const claude = join(samples, 'claude')
const codex = join(samples, 'codex')

const lines = (rows: unknown[]): string => rows.map((row) => JSON.stringify(row)).join('\n') + '\n'

mkdirSync(join(claude, 'projects', 'sample'), { recursive: true })
writeFileSync(
  join(claude, 'projects', 'sample', 'a1.jsonl'),
  lines([
    {
      type: 'user',
      sessionId: 'a1',
      cwd: samples,
      message: { role: 'user', content: 'Проверь ведомость арматуры плиты П-1' }
    },
    {
      type: 'assistant',
      sessionId: 'a1',
      message: { role: 'assistant', content: [{ type: 'text', text: 'Позиция 4 не сходится.' }] }
    }
  ])
)
mkdirSync(join(codex, 'sessions', '2026', '12', '01'), { recursive: true })
writeFileSync(
  join(codex, 'sessions', '2026', '12', '01', 'rollout-b2.jsonl'),
  lines([
    { type: 'session_meta', payload: { id: 'b2', cwd: samples } },
    {
      type: 'response_item',
      payload: {
        type: 'message',
        role: 'user',
        content: [{ type: 'input_text', text: 'Собери спецификацию колонн' }]
      }
    },
    {
      type: 'response_item',
      payload: {
        type: 'message',
        role: 'assistant',
        content: [{ type: 'output_text', text: 'Спецификация собрана.' }]
      }
    }
  ])
)

/** Every file with its size, time and text: what «only read» means. */
function snapshot(root: string): string[] {
  return readdirSync(root, { recursive: true, encoding: 'utf-8' })
    .filter((name) => statSync(join(root, name)).isFile())
    .sort()
    .map((name) => {
      const path = join(root, name)
      return `${name}|${statSync(path).mtimeMs}|${readFileSync(path, 'utf-8')}`
    })
}
const before = [snapshot(claude), snapshot(codex)]

const stand = standFixture({
  mode: 'live',
  label: 'live-t130-chat-import',
  withoutProviderKey: true,
  env: { CLAUDE_CONFIG_DIR: claude, CODEX_HOME: codex }
})

test.afterAll(() => rmSync(samples, { recursive: true, force: true, maxRetries: 5 }))

async function openImport(page: Page): Promise<void> {
  await page.keyboard.press('Control+k')
  await page.getByPlaceholder(/Поиск чатов/).fill('Claude Code')
  // Their list does not listen to a mouse that stands still: the row is chosen by keyboard.
  const row = page.getByRole('option', { name: /Импортировать чат/ })
  await expect(row).toHaveCount(1)
  // The list settles after the search a moment later and drops a choice made before that.
  await expect(async () => {
    await page.keyboard.press('ArrowDown')
    await expect(row).toHaveAttribute('aria-selected', 'true', { timeout: 1_000 })
  }).toPass({ timeout: 15_000 })
  await page.keyboard.press('Enter')
}

test('T130.1 чаты Claude Code и Codex видны, чат продолжается у нас, их папки не изменены', async () => {
  test.setTimeout(400_000)
  const page = await mainWindow(stand.get())
  await hideFirstRunSurfaces(page)
  await openProject(stand.get(), page)
  await openImport(page)

  const codexRow = page.getByRole('button', { name: /Собери спецификацию колонн/ })
  await expect(codexRow).toBeVisible({ timeout: 60_000 })
  const claudeRow = page.getByRole('button', { name: /Проверь ведомость арматуры/ })
  await claudeRow.click()
  await expect(page.getByText('Позиция 4 не сходится.')).toBeVisible({ timeout: 30_000 })
  await record(test.info(), page)
  await page.locator('.session-import footer button').click()

  // The chat opens in our feed and the field waits for the next message.
  await expect(page.locator('.session-import')).toHaveCount(0, { timeout: 60_000 })
  await expect(page.getByText('Позиция 4 не сходится.')).toBeVisible({ timeout: 60_000 })
  await expect(page.getByRole('textbox', { name: /Сообщение/ })).toBeVisible()
  await record(test.info(), page)
  expect([snapshot(claude), snapshot(codex)]).toEqual(before)
})

test('T130.2 повторный импорт открывает ту же копию, а не вторую', async () => {
  const page = await mainWindow(stand.get())
  await openImport(page)
  await page.getByRole('button', { name: /Проверь ведомость арматуры/ }).click()
  await expect(page.locator('.session-import footer button')).toHaveText(/Открыть/, {
    timeout: 60_000
  })
  await record(test.info(), page)
})

// The earlier chat belongs to a folder that is no project of ours: it must not disappear.
test('T130.3 чат из папки, которая не наш проект, остаётся в списке чатов', async () => {
  const page = await mainWindow(stand.get())
  await page.keyboard.press('Escape')
  await expect(page.locator('.session-import')).toHaveCount(0)
  await page.reload()
  await hideFirstRunSurfaces(page)
  const row = page
    .locator('aside, nav, [data-slot*="sidebar"]')
    .getByText(/Проверь ведомость арматуры/)
    .first()
  await expect(row).toBeVisible({ timeout: 90_000 })
  await record(test.info(), page)
  await row.click()
  await expect(page.getByText('Позиция 4 не сходится.')).toBeVisible({ timeout: 60_000 })
})
