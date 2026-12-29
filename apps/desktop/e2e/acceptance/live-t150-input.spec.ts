// Task T150 (UR79, UR81) on the REAL core with the free stub model: a reply quotes a message or a
// part of it, a prompt sent before completes itself without a request to the model, a turn waits
// for the network and goes on, the turn limit of a goal is 20 until the person changes it.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

import { expect, type Page, test } from '@playwright/test'

import { desktopDir, send } from '../lib/app'
import { launchStubStand, type StubStand } from '../lib/stub-stand'
import { turn } from '../lib/turn'

test.describe.configure({ mode: 'serial' })

let at: StubStand
const ANSWER = 'Класс бетона плиты B25. Арматура верхней зоны A500C, шаг 200.'
const shot = (name: string) =>
  at.page.screenshot({ path: join(desktopDir, 'test-results', `${name}.png`) })
const editor = (page: Page) => page.locator('[data-slot=composer-rich-input]').last()

test.beforeAll(async () => {
  test.setTimeout(400_000)
  at = await launchStubStand('live-t150')
})
test.afterAll(async () => {
  test.setTimeout(200_000)
  await at?.close()
})

test('T150.1 a reply quotes a part of the answer, reaches the model and leads back', async () => {
  test.setTimeout(240_000)
  const { page, model } = at
  model.answers.push(ANSWER)
  await turn(page, 'Проверь армирование плиты')
  const answer = page.getByText('Класс бетона плиты B25').last()
  await expect(answer).toBeVisible()

  // Select one word with the mouse, then «Ответить» of the right-click menu.
  await answer.dblclick()
  const part = await page.evaluate(() => window.getSelection()?.toString().trim() ?? '')
  expect(part.length).toBeGreaterThan(1)
  expect(part.length).toBeLessThan(20)
  await answer.click({ button: 'right' })
  await shot('t150-selected')
  await page.getByRole('menuitem', { name: 'Ответить' }).click()
  const bar = page.locator('[data-slot=composer-reply-bar]')
  await expect(bar).toBeVisible()
  await shot('t150-reply-bar')
  const quoted = await bar.innerText()
  expect(quoted).not.toMatch(/Hermes/)
  expect(quoted).toContain(part)
  expect(quoted).not.toContain('Арматура')

  model.answers.push('Проверил.')
  await turn(page, 'Почему именно так?')
  await expect(bar).toHaveCount(0)
  expect(model.prompts.at(-1)).toContain('Почему именно так?')
  expect(model.prompts.at(-1)).toContain(part)
  // Between two open panels the chat is narrow: the time under the answer stays whole.
  const time = page.locator('[data-slot=aui_turn-duration]').last()
  await expect(time).toBeVisible()
  const [timeLeft, rowLeft] = await time.evaluate((element) => [
    element.getBoundingClientRect().left,
    element.parentElement!.getBoundingClientRect().left
  ])
  expect(timeLeft).toBeGreaterThanOrEqual(rowLeft)
  const header = page.locator('[data-slot=aui_user-reply-header]').last()
  await expect(header).toBeVisible()
  await header.click()
  await shot('t150-replied')
})

test('T150.2 a prompt sent before completes itself without a request to the model', async () => {
  const { page, model } = at
  const asked = model.prompts.length
  await editor(page).click()
  await page.keyboard.type('Проверь арм')
  const ghost = page.locator('[data-slot=composer-history-ghost]')
  await expect(ghost).toBeVisible()
  await shot('t150-ghost')
  await page.keyboard.press('Tab')
  await expect(editor(page)).toHaveText('Проверь армирование плиты')
  expect(model.prompts.length).toBe(asked)
  await page.keyboard.press('Control+A')
  await page.keyboard.press('Delete')
})

test('T150.3 a turn waits for the network and goes on by itself', async () => {
  test.setTimeout(400_000)
  const { page, model } = at
  await model.offline()
  await send(page, 'Посчитай нагрузку')
  await expect(page.getByText(/Нет связи с 127\.0\.0\.1/).first()).toBeVisible({
    timeout: 240_000
  })
  await shot('t150-offline')
  model.answers.push('Нагрузка 4,2 кПа.')
  await model.online()
  await expect(page.getByText('Нагрузка 4,2 кПа.').last()).toBeVisible({ timeout: 90_000 })
  await shot('t150-back')
})

test('T150.4 the turn limit of a goal is 20 and suggestions of a next message are off', async () => {
  const yaml = readFileSync(join(at.stand.profileDir!, 'config.yaml'), 'utf-8')
  expect(yaml).toMatch(/goals:\r?\n(?:[ \t]+.*\r?\n)*?[ \t]+max_turns: 20\b/)
  expect(yaml).toMatch(/prompt_suggestions: false/)
})
