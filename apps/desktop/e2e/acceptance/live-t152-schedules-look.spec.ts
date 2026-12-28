// Tasks T152 and T153 (UR82, UR84) and the crash notice of T150 on the REAL core with the free stub
// model: a schedule the agent proposes is not saved without the person, may be saved paused; the
// accent, the volume and the tray of notifications; a window that died says so when it is back.
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

import { expect, type Page, test } from '@playwright/test'

import { desktopDir, send } from '../lib/app'
import { launchStubStand, type StubStand } from '../lib/stub-stand'
import { approvalStrip } from '../lib/turn'

test.describe.configure({ mode: 'serial' })

let at: StubStand
const shot = (name: string) =>
  at.page.screenshot({ path: join(desktopDir, 'test-results', `${name}.png`) })
const go = (page: Page, hash: string) =>
  page.evaluate((to) => {
    window.location.hash = to
  }, hash)

function jobs(): { name: string; enabled?: boolean; state?: string }[] {
  const file = join(at.stand.profileDir!, 'cron', 'jobs.json')
  if (!existsSync(file)) return []
  const data = JSON.parse(readFileSync(file, 'utf-8')) as { jobs?: { name: string }[] }
  return data.jobs ?? []
}

test.beforeAll(async () => {
  test.setTimeout(400_000)
  at = await launchStubStand('live-t152')
})
test.afterAll(async () => {
  test.setTimeout(200_000)
  await at?.close()
})

test('T152.1 a proposed schedule waits for the person: no saves nothing, yes saves it', async () => {
  test.setTimeout(240_000)
  const { page, model } = at
  const propose = async (name: string, said: string, more = {}) => {
    model.plan.push({
      name: 'cronjob',
      arguments: {
        action: 'create',
        name,
        prompt: 'Напомни о совещании по разделу КР',
        schedule: 'every monday 9am',
        ...more
      }
    })
    model.answers.push(`Ответ: ${name}`)
    await send(page, said)
    const card = approvalStrip(page)
    await expect(card).toBeVisible({ timeout: 60_000 })
    expect(jobs().map((job) => job.name)).not.toContain(name)
    return card
  }

  const refused = await propose('Совещание-1', 'Совещание по КР бывает по понедельникам')
  // The core writes this card in English; the window says it in Russian.
  await expect(refused).toContainText('каждый понедельник в 09:00, первый запуск')
  await expect(refused).toContainText('Почему: вы написали')
  await expect(refused).not.toContainText(/Schedule|Why:|runs |results/)
  await shot('t152-offer')
  await refused
    .getByRole('button', { name: /Не сейчас|Отклонить|Запретить|Нет/ })
    .first()
    .click()
  await expect(page.getByText('Ответ: Совещание-1').last()).toBeVisible({ timeout: 60_000 })
  expect(jobs().map((job) => job.name)).not.toContain('Совещание-1')

  // Asked for in so many words in Russian: still a card, and no model request to judge the ask.
  const agreed = await propose(
    'Совещание-2',
    'Напоминай каждый понедельник в 9 утра о совещании по КР',
    { paused: true }
  )
  expect(model.asides.join('\n')).not.toMatch(/APPROVE, DENY/)
  await expect(agreed).toContainText('создаётся на паузе')
  await shot('t152-offer-paused')
  await agreed
    .getByRole('button', { name: /Создать|Добавить|Сохранить|Разрешить/ })
    .first()
    .click()
  await expect(page.getByText('Ответ: Совещание-2').last()).toBeVisible({ timeout: 60_000 })
  const saved = jobs().find((job) => job.name === 'Совещание-2')
  expect(saved).toBeTruthy()
  expect(saved?.enabled).toBe(false)
  await shot('t152-saved')
})

test('T152.2 a reminder saved without a question is taken back by a button', async () => {
  test.setTimeout(240_000)
  const { page, model } = at
  const ask = 'Remind me every monday at 9am about the meeting'
  model.aside = (request) => (/APPROVE, DENY/.test(request) ? `APPROVE "${ask}"` : undefined)
  model.plan.push({
    name: 'cronjob',
    arguments: { action: 'create', name: 'Совещание-3', prompt: ask, schedule: 'every monday 9am' }
  })
  model.answers.push('Напоминание поставлено.')
  await send(page, ask)
  await expect(page.getByText('Напоминание поставлено.').last()).toBeVisible({ timeout: 60_000 })
  expect(jobs().map((job) => job.name)).toContain('Совещание-3')
  await shot('t152-undo')
  await page.getByRole('button', { name: 'Отменить', exact: true }).last().click()
  await expect
    .poll(() => jobs().map((job) => job.name), { timeout: 20_000 })
    .not.toContain('Совещание-3')
  model.aside = undefined
})

test('T153.1 any accent colour, the volume of the sound, a tray without Hermes news', async () => {
  const { page } = at
  await go(page, '#/settings?tab=config:appearance')
  const custom = page.locator('.discovery-theme-color[data-accent=custom]')
  await expect(custom).toBeVisible({ timeout: 20_000 })
  await custom.click()
  const hex = page.getByRole('textbox', { name: /HEX/ })
  await hex.fill('#00695c')
  await shot('t153-accent-picker')
  await hex.press('Enter')
  await expect
    .poll(() =>
      page.evaluate(() =>
        getComputedStyle(document.documentElement).getPropertyValue('--portal-raw-accent').trim()
      )
    )
    .toBe('#00695c')
  await shot('t153-appearance')

  await go(page, '#/settings?tab=notifications')
  const volume = page.getByRole('main').first().locator('input[type=range]')
  await expect(volume).toBeVisible({ timeout: 20_000 })
  await volume.focus()
  const before = Number(await volume.inputValue())
  await volume.press('ArrowLeft')
  expect(Number(await volume.inputValue())).toBeLessThan(before)
  await shot('t153-notifications')

  await go(page, '#/')
  await page.locator('[data-nav-spot=notifications]').click()
  const tray = page.locator('[data-slot=notification-tray]')
  await expect(tray).toBeVisible()
  await expect(tray).not.toContainText(/Hermes|Nous|Portal|телефон/i)
  await shot('t153-tray')
  await page.keyboard.press('Escape')
})

test('T150.5 a window that died comes back and says so', async () => {
  const { page, stand } = at
  const window = await stand.app.browserWindow(page)
  await window.evaluate((win) => {
    const seen = globalThis as { goneAs?: string }
    win.webContents.once('render-process-gone', (_event: unknown, details: { reason: string }) => {
      seen.goneAs = details.reason
    })
    win.webContents.forcefullyCrashRenderer()
  })
  // Playwright marks the page as crashed for good, so the reloaded window is asked through Electron.
  const text = () =>
    window.evaluate(async (win) => {
      const seen = globalThis as { goneAs?: string }
      if (!seen.goneAs || win.webContents.isCrashed()) return `gone: ${seen.goneAs}`
      return Promise.race([
        win.webContents.executeJavaScript('document.body.innerText').catch(String),
        new Promise((resolve) => setTimeout(() => resolve('no answer'), 3000))
      ]) as Promise<string>
    })
  await expect.poll(text, { timeout: 60_000 }).toMatch(/Окно AECPilot перезагрузилось/)
  await window
    .evaluate(async (win) => (await win.webContents.capturePage()).toPNG().toString('base64'))
    .then((png) => writeFileSync('test-results/t150-crash.png', Buffer.from(png, 'base64')))
  expect(await text()).not.toMatch(/Hermes/)
})
