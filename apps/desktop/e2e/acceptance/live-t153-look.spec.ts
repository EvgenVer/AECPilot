// Tasks T150 and T153 (UR79, UR84) on the REAL core with the free stub model: a command takes the
// attached picture along; the border of the pinned chats is moved with the mouse and stays; the
// consent card shows the command and the reason. A picture of each screen in the light and the dark theme.
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

import { expect, test } from '@playwright/test'

import { desktopDir, reviveStrandedSession, send } from '../lib/app'
import { launchStubStand, type StubStand } from '../lib/stub-stand'
import { approvalStrip, turn } from '../lib/turn'

test.describe.configure({ mode: 'serial' })

let at: StubStand
const shot = (name: string) =>
  at.page.screenshot({ path: join(desktopDir, 'test-results', `${name}.png`) })
const PNG =
  'iVBORw0KGgoAAAANSUhEUgAAAAoAAAAKCAYAAACNMs+9AAAAFUlEQVR42mNk+M9Qz0AEYBxVSF+FABJADveWkH6oAAAAAElFTkSuQmCC'

test.beforeAll(async () => {
  test.setTimeout(400_000)
  at = await launchStubStand('live-t153')
})
test.afterAll(async () => {
  test.setTimeout(200_000)
  await at?.close()
})

test('T150.5 a command is sent together with the attached picture', async () => {
  test.setTimeout(240_000)
  const { model, page } = at
  model.answers.push('Начинаем.')
  await turn(page, 'Начало')
  const composer = await reviveStrandedSession(page)
  await composer.evaluate((element, png) => {
    const bytes = Uint8Array.from(atob(png), (char) => char.charCodeAt(0))
    const data = new DataTransfer()
    data.items.add(new File([bytes], 'узел.png', { type: 'image/png' }))
    element.dispatchEvent(
      new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true })
    )
  }, PNG)
  const attachments = page.locator('[data-slot="composer-attachments"]')
  await expect(attachments.getByRole('button').first()).toBeVisible({ timeout: 30_000 })
  const before = model.prompts.length
  model.answers.push('План готов.')
  await send(page, '/plan проверить узел по картинке')
  await expect(page.getByText('План готов.').last()).toBeVisible({ timeout: 90_000 })
  await shot('t150-command-with-picture')
  const sent = model.prompts.slice(before).join('\n')
  expect(sent).toContain('проверить узел по картинке')
  expect(sent).toMatch(/\.png|image/i)
  await expect(attachments).toHaveCount(0)
})

test('T149.4 the consent card shows the command and why it asks; only another computer is named', async () => {
  test.setTimeout(240_000)
  const { model, page } = at
  model.plan.push({ name: 'terminal', arguments: { command: 'rm -rf старое' } })
  model.answers.push('Не удаляю.')
  await send(page, 'Удали старое')
  const card = approvalStrip(page)
  await expect(card).toBeVisible({ timeout: 60_000 })
  await shot('t149-computer')
  await expect(card).toContainText('rm -rf старое')
  await expect(card).toContainText('Запрошено, потому что')
  await expect(card).not.toContainText(/компьютер/)
  await card
    .getByRole('button', { name: /^(Отклонить|Запретить)/ })
    .first()
    .click()
  await expect(page.getByText('Не удаляю.').last()).toBeVisible({ timeout: 60_000 })
})

test('T153.5 the border of the pinned chats moves with the mouse and stays', async () => {
  test.setTimeout(240_000)
  const { page } = at
  for (let i = 0; i < 5; i += 1) {
    const row = page.locator('[data-slot=agent-section] .portal-session-row').nth(1)
    await row.click({ button: 'right' })
    await page
      .getByRole('menuitem', { name: /^Закрепить/ })
      .first()
      .click()
  }
  const border = page.getByRole('separator', { name: /закреп/i })
  await expect(border).toBeVisible()
  const section = page.getByRole('region', { name: /закреп/i }).first()
  const height = () => section.evaluate((element) => (element as HTMLElement).offsetHeight)
  const before = await height()
  const drag = async (dy: number) => {
    const box = (await border.boundingBox())!
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
    await page.mouse.down()
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2 + dy, { steps: 6 })
    await page.mouse.up()
    await page.waitForTimeout(400)
  }
  await drag(-70)
  const after = await height()
  expect(after).toBeLessThan(before - 30)
  await page.reload()
  await expect(border).toBeVisible({ timeout: 60_000 })
  await expect.poll(height).toBe(after)
  await shot('t153-pinned')
})

test('T153.6 the same screens in the dark theme', async () => {
  test.setTimeout(240_000)
  const { page } = at
  const go = async (hash: string, name: string) => {
    await page.evaluate((next) => {
      window.location.hash = next
    }, hash)
    await page.waitForTimeout(1500)
    await shot(name)
  }
  await go('#/settings?tab=config:appearance', 't153-light-settings')
  await page.getByText('Тёмная', { exact: true }).first().click()
  await expect
    .poll(() => page.evaluate(() => document.documentElement.classList.contains('dark')))
    .toBe(true)
  await go('#/settings?tab=config:appearance&page=theme', 't153-dark-theme')
  await go('#/settings?tab=notifications&page=sounds', 't153-dark-sounds')
  await go('#/aec-tasks', 't153-dark-tasks')
  await go('#/', 't153-dark-chat')
})

test('T150.6 an action cut off by a crash of the core is not run a second time', async () => {
  test.setTimeout(400_000)
  const { model, page, stand } = at
  const count = join(stand.projectDir, 'счёт.txt')
  const runs = () =>
    existsSync(count) ? readFileSync(count, 'utf-8').trim().split(/\s+/).length : 0
  model.plan.push({ name: 'terminal', arguments: { command: 'echo раз >> счёт.txt; sleep 60' } })
  model.answers.push('Продолжаю после обрыва.')
  await send(page, 'Запиши в счёт')
  const card = approvalStrip(page)
  await expect
    .poll(
      async () => {
        if (await card.isVisible()) {
          await card
            .getByRole('button', { name: /^Выполнить/ })
            .first()
            .click()
        }
        return runs()
      },
      { timeout: 60_000 }
    )
    .toBe(1)
  // The core dies in the middle of the command, as in a power cut.
  const { pid } = JSON.parse(readFileSync(join(stand.profileDir!, 'gateway.pid'), 'utf-8')) as {
    pid: number
  }
  process.kill(pid, 'SIGKILL')
  // The chat stops and says so; the new message waits until the person decides about the lost one.
  await expect(page.getByText('Ход потерян при перезапуске')).toBeVisible({ timeout: 120_000 })
  await shot('t150-cut-off')
  const before = model.prompts.length
  await send(page, 'Что с командой?')
  await page.waitForTimeout(10_000)
  expect(model.prompts.length).toBe(before)
  expect(runs()).toBe(1)
  await page.getByRole('button', { name: 'Отбросить' }).first().click()
  await expect.poll(() => model.prompts.length, { timeout: 90_000 }).toBeGreaterThan(before)
  expect(model.prompts.at(-1)).toContain('Что с командой?')
  await expect(page.getByText('Продолжаю после обрыва.').last()).toBeVisible({ timeout: 60_000 })
  await shot('t150-cut-off-next')
  expect(runs()).toBe(1)
})
