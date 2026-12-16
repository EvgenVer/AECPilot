// Task T129 (UR74, decision 0030) on the REAL core: with «Запускать вместе с Windows» on, the
// closed window hides into the tray and a scheduled task still fires; started by Windows, the
// program shows no window; «Выйти» leaves no process. The task is a script of the core itself
// (`no_agent`): no provider key and no model calls, free. The registry is not touched: only an
// installed program registers itself (checked with the installer, T134).
import { expect, test } from '@playwright/test'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { connect } from 'node:net'
import { join } from 'node:path'

import { hideFirstRunSurfaces, mainWindow, openProject, standFixture } from '../lib/app'
import { record } from '../lib/evidence'

test.describe.configure({ mode: 'serial' })

const stand = standFixture({
  mode: 'live',
  label: 'live-t129-start-with-windows',
  withoutProviderKey: true
})

const marks = (): string => join(stand.get().profileDir!, 'e2e-marks.txt')
const fired = (): number =>
  existsSync(marks()) ? readFileSync(marks(), 'utf-8').trim().split(/\s+/).length : 0

/** Is any window of the program on the screen? */
const visible = (): Promise<boolean> =>
  stand
    .get()
    .app.evaluate(({ BrowserWindow }) =>
      BrowserWindow.getAllWindows().some((win) => win.isVisible())
    )

const answers = (port: number): Promise<boolean> =>
  new Promise((resolve) => {
    const socket = connect(port, '127.0.0.1')
    socket.once('connect', () => (socket.destroy(), resolve(true)))
    socket.once('error', () => resolve(false))
  })

const corePort = (): number =>
  Number(
    [
      ...stand
        .get()
        .mainOutput()
        .matchAll(/gateway ready.*?127\.0\.0\.1:(\d+)/g)
    ].at(-1)![1]
  )

test('T129.1 выключено по умолчанию; включённое прячет закрытое окно, и задача срабатывает', async () => {
  test.setTimeout(500_000)
  const page = await mainWindow(stand.get())
  await hideFirstRunSurfaces(page)
  await openProject(stand.get(), page)

  mkdirSync(join(stand.get().profileDir!, 'scripts'), { recursive: true })
  writeFileSync(
    join(stand.get().profileDir!, 'scripts', 'e2e-mark.py'),
    `open(${JSON.stringify(marks())}, 'a').write('x ')\nprint('ok')\n`
  )
  const job = await page.evaluate(
    (body) =>
      window.aecpilot.gatewayRest('/api/cron/jobs', { method: 'POST', body, timeoutMs: 60_000 }),
    {
      name: 'e2e-фон',
      schedule: '* * * * *',
      no_agent: true,
      script: 'e2e-mark.py',
      deliver: 'local'
    }
  )
  expect(job).toBeTruthy()

  await page.evaluate(() => {
    location.hash = '#/settings?tab=system'
  })
  const toggle = page.getByRole('switch', { name: /Запускать вместе с Windows/ })
  await expect(toggle).toHaveAttribute('aria-checked', 'false', { timeout: 60_000 })
  await toggle.click()
  await expect(toggle).toHaveAttribute('aria-checked', 'true')
  await expect(page.getByText(/запускается при входе в Windows/)).toBeVisible()
  await record(test.info(), page)

  // The person presses the window's cross.
  await stand.get().app.evaluate(({ BrowserWindow }) => {
    for (const win of BrowserWindow.getAllWindows()) if (win.isVisible()) win.close()
  })
  await expect.poll(visible).toBe(false)
  const before = fired()
  await expect.poll(fired, { timeout: 200_000, intervals: [2_000] }).toBeGreaterThan(before)
  expect(await visible()).toBe(false)
})

test('T129.2 запуск при входе в Windows: окна нет, проект открыт, задача срабатывает; ярлык показывает окно', async () => {
  test.setTimeout(500_000)
  await stand.get().relaunch(['--hidden'])
  await expect
    .poll(() => stand.get().mainOutput(), { timeout: 240_000 })
    .toContain('window created in the background')
  const page = await mainWindow(stand.get())
  expect(await visible()).toBe(false)
  await expect
    .poll(() => page.evaluate(() => window.aecpilot.getCurrentProject()), { timeout: 60_000 })
    .toBeTruthy()
  const before = fired()
  await expect.poll(fired, { timeout: 200_000, intervals: [2_000] }).toBeGreaterThan(before)
  expect(await visible()).toBe(false)

  // The shortcut pressed over the running program: the second copy hands over and leaves.
  await stand.get().app.evaluate(({ app }) => {
    app.emit('second-instance', {}, ['AECPilot.exe', '--hidden'], '')
  })
  expect(await visible()).toBe(false)
  await stand.get().app.evaluate(({ app }) => {
    app.emit('second-instance', {}, ['AECPilot.exe'], '')
  })
  await expect.poll(visible).toBe(true)
  await record(test.info(), page)
})

test('T129.3 «Выйти из AECPilot» останавливает программу и её ядро', async () => {
  test.setTimeout(120_000)
  const port = corePort()
  expect(await answers(port)).toBe(true)
  const child = stand.get().app.process()
  await stand.get().app.evaluate(({ BrowserWindow }) => {
    for (const win of BrowserWindow.getAllWindows()) if (win.isVisible()) win.close()
  })
  // What the icon's menu does.
  await stand
    .get()
    .app.evaluate(({ app }) => app.quit())
    .catch(() => undefined)
  await expect.poll(() => child.exitCode, { timeout: 60_000 }).not.toBeNull()
  expect(await answers(port), 'ядро остановлено вместе с программой').toBe(false)
})
