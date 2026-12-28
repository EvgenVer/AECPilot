// Task T142 on the mock (UR67): the board, the Gantt chart, a canvas and the «Задачи» page in
// the look of the main window. The shots in `test-results/look/` are for the eyes — next to
// the main window, light and dark, wide and narrow; the checks hold what a machine can hold:
// the same fonts and colours as the main window, nothing cut off in a narrow window, and
// every word in the language of the interface.

import { mkdirSync } from 'node:fs'
import { join } from 'node:path'

import { expect, test, type Page } from '@playwright/test'

import { desktopDir, hideFirstRunSurfaces, mainWindow, openProject, standFixture } from '../lib/app'
import { record } from '../lib/evidence'

test.describe.configure({ mode: 'serial' })

const stand = standFixture({ mode: 'mock', label: 'blocks-t142' })
const OUT = join(desktopDir, 'test-results', 'look')
const WIDE = { width: 1360, height: 820 }
const NARROW = { width: 760, height: 700 }
const windows: Record<string, Page> = {}
let page: Page

async function size(target: Page, to: { width: number; height: number }): Promise<void> {
  const handle = await stand.get().app.browserWindow(target)
  await handle.evaluate((win, value) => win.setContentSize(value.width, value.height), to)
  await target.waitForTimeout(500)
}

async function shot(target: Page, name: string): Promise<void> {
  mkdirSync(OUT, { recursive: true })
  await target.screenshot({ path: join(OUT, `${name}.png`) })
}

async function open(name: string, click: () => Promise<void>): Promise<void> {
  const opened = stand.get().app.waitForEvent('window')
  await click()
  windows[name] = await opened
  await expect(windows[name].getByTestId(name)).toBeVisible({ timeout: 30_000 })
}

/** What the window paints itself with, as the browser resolved it. */
const look = (target: Page, root: string): Promise<Record<string, string>> =>
  target.evaluate((selector) => {
    const style = getComputedStyle(document.querySelector(selector)!)
    const value = (name: string): string => style.getPropertyValue(name).trim()
    return {
      canvas: value('--portal-surface-canvas'),
      stage: value('--portal-surface-stage'),
      brand: value('--portal-surface-brand'),
      display: value('--portal-font-display')
    }
  }, root)

test('T142.1 the windows open with the colours and fonts of the main window', async () => {
  page = await mainWindow(stand.get())
  await hideFirstRunSurfaces(page)
  await openProject(stand.get(), page)
  await page.evaluate(async () => {
    const api = window.aecpilot
    const people = [
      { id: 'ivan', name: 'Иван Петров', roles: ['расчёт'], color: '#2f6fbe' },
      { id: 'olga', name: 'Ольга', roles: ['чертежи'], color: '#2e9e6b' }
    ]
    await api.tasksSetPeople(people)
    const day = (shift: number): string =>
      new Date(Date.now() + shift * 86_400_000).toISOString().slice(0, 10)
    const make = async (input: Record<string, unknown>): Promise<string> => {
      const reply = await api.tasksCreate(input)
      if (!reply.ok) throw new Error(reply.error)
      return reply.value.id
    }
    const loads = await make({
      title: 'КР: сбор нагрузок на плиту перекрытия',
      status: 'in-progress',
      priority: 'high',
      assignees: ['ivan'],
      start: day(-2),
      due: day(2)
    })
    await make({
      title: 'КР: расчёт монолитной плиты на отметке +3.300 в осях 1–12 / А–Ж',
      assignees: ['ivan'],
      start: day(3),
      due: day(9),
      dependencies: [loads]
    })
    await make({ title: 'КЖ: чертежи плиты', assignees: ['olga'], start: day(10), due: day(15) })
    await make({ title: 'Экспертиза', type: 'milestone', due: day(18) })
    await make({ title: 'Проверить анкеровку узла У-5' })
  })
  await page.evaluate(() => {
    window.location.hash = '#/aec-tasks'
  })
  await open('board', () => page.getByTestId('open-board').click())
  await open('gantt', () => page.getByTestId('open-gantt').click())
  await page.getByTestId('canvas-new-name').fill('Узел У-5')
  await open('canvas', () =>
    page.getByRole('button', { name: /^(Создать холст|Create a canvas)$/ }).click()
  )
  const main = await look(page, 'body')
  expect(main.canvas).not.toBe('')
  for (const target of Object.values(windows)) {
    expect(await look(target, '.workbench')).toEqual(main)
    const heading = target.locator('h1')
    expect(await heading.evaluate((one) => getComputedStyle(one).fontFamily)).toContain('Oswald')
  }
})

for (const scheme of ['light', 'dark'] as const) {
  test(`T142.2 shots: ${scheme}`, async () => {
    test.setTimeout(180_000)
    if (scheme === 'dark') {
      await page.evaluate(() => {
        window.location.hash = '#/settings?tab=config:appearance'
      })
      await page.getByText('Тёмная', { exact: true }).first().click()
      for (const target of Object.values(windows)) {
        await expect
          .poll(() => target.evaluate(() => document.documentElement.classList.contains('dark')))
          .toBe(true)
      }
      await page.evaluate(() => {
        window.location.hash = '#/aec-tasks'
      })
      await page.waitForTimeout(800)
    }
    await size(page, WIDE)
    await shot(page, `${scheme}-main-tasks`)
    for (const [name, target] of Object.entries(windows)) {
      for (const [width, to] of [
        ['wide', WIDE],
        ['narrow', NARROW]
      ] as const) {
        await size(target, to)
        await shot(target, `${scheme}-${name}-${width}`)
        // Nothing sticks out of the window: every button of the header can be pressed.
        const outside = await target.evaluate(
          () =>
            [...document.querySelectorAll('.workbench-header button, .workbench-header select')]
              .map((one) => one.getBoundingClientRect())
              .filter((box) => box.width > 0 && (box.right > innerWidth || box.left < 0)).length
        )
        expect(outside, `${name} ${width}`).toBe(0)
      }
    }
    await size(windows.board, WIDE)
    await windows.board.getByText('КЖ: чертежи плиты').click()
    await expect(windows.board.getByTestId('card-panel')).toBeVisible()
    await shot(windows.board, `${scheme}-board-card`)
    await size(windows.board, NARROW)
    await shot(windows.board, `${scheme}-board-card-narrow`)
    await windows.board.getByTestId('card-panel').getByRole('button', { name: 'Закрыть' }).click()
    await size(windows.gantt, WIDE)
    await windows.gantt.getByTestId('gantt-plan-open').click()
    await shot(windows.gantt, `${scheme}-gantt-plan`)
    await windows.gantt
      .getByTestId('gantt-plan-panel')
      .getByRole('button', { name: 'Закрыть' })
      .click()
    await record(test.info(), windows.gantt)
  })
}

test('T142.3 every word follows the language of the interface', async () => {
  test.setTimeout(180_000)
  const words = (target: Page): Promise<string[]> =>
    target.evaluate(() => {
      const root = document.body.cloneNode(true) as HTMLElement
      for (const one of root.querySelectorAll('script, style, .excalidraw')) one.remove()
      // The columns are the project's own data, like the titles and the initials of people.
      for (const one of root.querySelectorAll('.board-column-head')) one.remove()
      for (const one of root.querySelectorAll('.board-card, .workbench-popover')) one.remove()
      const texts: string[] = []
      const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT)
      for (let node = walker.nextNode(); node; node = walker.nextNode()) {
        texts.push(node.textContent ?? '')
      }
      for (const one of root.querySelectorAll('[aria-label], [title], [placeholder]')) {
        for (const name of ['aria-label', 'title', 'placeholder']) {
          texts.push(one.getAttribute(name) ?? '')
        }
      }
      return texts.map((text) => text.trim()).filter(Boolean)
    })
  // The names the person gave stay as they are in any language.
  // So do the names of the keys.
  const KEYS = /Ctrl|Shift/g
  const OWN = /КР|КЖ|Экспертиза|анкеровк|Узел|Иван|Ольга|AECPilot|PDF|Excalidraw/
  for (const target of Object.values(windows)) {
    const latin = (await words(target)).filter(
      (one) => /[A-Za-z]{3,}/.test(one.replace(KEYS, '')) && !OWN.test(one)
    )
    expect(latin).toEqual([])
  }
  await page.evaluate(() => window.localStorage.setItem('aecpilot.ui-language', 'en'))
  for (const [name, target] of Object.entries(windows)) {
    // The open windows follow the switch by themselves.
    await expect(target.getByTestId(name)).toBeVisible({ timeout: 30_000 })
    await target.waitForTimeout(500)
    const russian = (await words(target)).filter((one) => /[А-Яа-яЁё]/.test(one) && !OWN.test(one))
    expect(russian).toEqual([])
    await shot(target, `en-${name}`)
  }
  await page.evaluate(() => window.localStorage.setItem('aecpilot.ui-language', 'ru'))
})
