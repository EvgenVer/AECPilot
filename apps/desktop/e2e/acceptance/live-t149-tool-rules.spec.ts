// Task T149 (UR78) on the REAL core with the free stub model: «allow / ask / deny» set on our card
// of the safety page is what the core enforces: a denied tool does not run at all, an asked one
// waits for the person.
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

import { expect, type Page, test } from '@playwright/test'

import { desktopDir, send } from '../lib/app'
import { record } from '../lib/evidence'
import { launchStubStand, type StubStand } from '../lib/stub-stand'
import { approvalStrip, turn } from '../lib/turn'

test.describe.configure({ mode: 'serial' })

let at: StubStand
const file = (name: string) => join(at.stand.projectDir, name)
const shot = (name: string) =>
  at.page.screenshot({ path: join(desktopDir, 'test-results', `${name}.png`) })

async function openRules(page: Page) {
  await page.evaluate(() => {
    window.location.hash = '#/settings?tab=config:safety'
  })
  const card = page.locator('details.aec-tool-rules')
  await expect(card).toBeVisible({ timeout: 20_000 })
  if (!(await card.evaluate((node) => (node as HTMLDetailsElement).open))) {
    await card.locator('summary').click()
  }
  return card
}

async function leaveSettings(page: Page) {
  await page.evaluate(() => {
    window.location.hash = '#/'
  })
}

test.beforeAll(async () => {
  test.setTimeout(400_000)
  at = await launchStubStand('live-t149', {
    files: (dir) => writeFileSync(join(dir, 'записка.md'), 'Бетон B25\n')
  })
})
test.afterAll(async () => {
  test.setTimeout(200_000)
  await at?.close()
})

test('T149.1 the rules set on the card reach the settings of the core', async () => {
  const { page } = at
  const card = await openRules(page)
  // Usage statistics for the authors of the core are out of the product (HX31).
  await expect(page.getByRole('main').first()).not.toContainText(/Hermes|Nous/)
  const choose = async (tool: string, verb: string) => {
    const button = card
      .getByRole('group', { name: tool, exact: true })
      .getByRole('button', { name: verb, exact: true })
    await button.click()
    await expect(button).toHaveAttribute('aria-pressed', 'true')
  }
  await choose('Выполнять команды', 'Запретить')
  await choose('Записывать файлы', 'Спрашивать')
  await shot('t149-rules')
  const config = join(at.stand.profileDir ?? '', 'config.yaml')
  await expect
    .poll(() => readFileSync(config, 'utf-8'), { timeout: 20_000 })
    .toMatch(/terminal: deny[\s\S]*write_file: ask|write_file: ask[\s\S]*terminal: deny/)
  await record(test.info(), page)
  await leaveSettings(page)
})

test('T149.2 a denied tool does not run, and the agent is told why', async () => {
  const { model, page } = at
  model.plan.push({ name: 'terminal', arguments: { command: 'echo x > следа-нет.txt' } })
  model.answers.push('Команду выполнить нельзя.')
  await turn(page, 'Выполни команду')
  await expect(page.getByText('Команду выполнить нельзя.').last()).toBeVisible()
  expect(existsSync(file('следа-нет.txt'))).toBe(false)
  await record(test.info(), page)
})

test('T149.3 an asked tool waits for the person: no is no, yes writes the file', async () => {
  const { model, page } = at
  for (const [answer, content] of [
    ['Запретить', 'Бетон B25\n'],
    ['Разрешить', 'Бетон B30\n']
  ]) {
    // The core refuses to overwrite a file the agent has not read, so it reads first, as an agent does.
    model.plan.push({ name: 'read_file', arguments: { path: 'записка.md' } })
    model.plan.push({
      name: 'write_file',
      arguments: { path: 'записка.md', content: 'Бетон B30\n' }
    })
    model.answers.push(`Ответ: ${answer}`)
    await send(page, `Запиши B30: ${answer}`)
    const approval = approvalStrip(page)
    await expect(approval).toBeVisible({ timeout: 60_000 })
    // The change line by line, in the window's language, instead of the raw arguments.
    await expect(approval.locator('[data-slot=tool-approval-diff]')).toContainText('Бетон B30')
    await expect(approval).toContainText('Запрошено, потому что')
    await expect(approval).not.toContainText('write_file')
    await shot(`t149-ask-${answer}`)
    expect(readFileSync(file('записка.md'), 'utf-8')).toBe('Бетон B25\n')
    await approval.getByRole('button', { name: answer }).first().click()
    await expect(page.getByText(`Ответ: ${answer}`).last()).toBeVisible({ timeout: 60_000 })
    expect(readFileSync(file('записка.md'), 'utf-8').replace(/\r\n/g, '\n')).toBe(content)
  }
  await record(test.info(), page)
})
