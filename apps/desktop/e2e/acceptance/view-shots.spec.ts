// Снимки нового вида окна (задача T124, SPEC UR67): пустой чат, раскрытая левая полоса с нашими
// разделами, оформление в настройках — в светлой и тёмной теме. Не проверка и вне гейта e2e (свой
// проект Playwright); картинки — в test-results/view/, для разбора глазами:
//
//   corepack pnpm -C apps/desktop exec electron-vite build
//   corepack pnpm -C apps/desktop exec playwright test --project=view

import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

import { test, type Page } from '@playwright/test'

import { hideFirstRunSurfaces, mainWindow, openProject, standFixture } from '../lib/app'

test.describe.configure({ mode: 'serial' })

const stand = standFixture({ mode: 'mock', label: 'view-shots' })
const OUT = join(__dirname, '..', '..', 'test-results', 'view')
const SIZE = { width: 1360, height: 820 }

async function shot(page: Page, name: string): Promise<void> {
  mkdirSync(OUT, { recursive: true })
  await stand.get().app.evaluate(({ BrowserWindow }, size) => {
    for (const win of BrowserWindow.getAllWindows()) {
      if (win.isVisible() && !win.isMinimized()) win.setContentSize(size.width, size.height)
    }
  }, SIZE)
  await page.waitForTimeout(800)
  await page.screenshot({ path: join(OUT, `${name}.png`) })
  await collectEnglish(page, name)
}

/** Английские подписи на экране (задача T124): текст, `aria-label`, `title` и `placeholder`, в
 *  которых есть латинское слово, — что человек видит или слышит не по-русски. Имена
 *  собственные, адреса и пути отсеиваются грубо; итог — список для разбора, а не проверка. */
const english = new Map<string, Set<string>>()

async function collectEnglish(page: Page, screen: string): Promise<void> {
  const found = await page.evaluate(() => {
    const keep = (value: string | null | undefined): string | null => {
      const text = (value ?? '').replace(/\s+/g, ' ').trim()
      if (!text || text.length > 120) return null
      if (!/\b[A-Za-z]{3,}\b/.test(text)) return null
      if (
        /^(AECPilot|e2e|Mock Model|OpenAI|Gemini|Vault|Vedomost|Zayavka|Example Domain)$/.test(text)
      )
        return null
      if (/[\\/:]|https?|\.(md|txt|pdf|png|docx?)\b/.test(text)) return null
      return text
    }
    const out = new Set<string>()
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT)
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const parent = node.parentElement
      if (!parent || parent.closest('script,style,iframe,[data-slot="message-content"],.aui-md'))
        continue
      const box = parent.getBoundingClientRect()
      if (box.width === 0 || box.height === 0) continue
      const text = keep(node.textContent)
      if (text) out.add(`text: ${text}`)
    }
    for (const element of document.querySelectorAll('[aria-label],[title],[placeholder]')) {
      for (const attr of ['aria-label', 'title', 'placeholder']) {
        const text = keep(element.getAttribute(attr))
        if (text) out.add(`${attr}: ${text}`)
      }
    }
    return [...out]
  })
  const bag = english.get(screen) ?? new Set<string>()
  for (const line of found) bag.add(line)
  english.set(screen, bag)
}

test.afterAll(() => {
  mkdirSync(OUT, { recursive: true })
  const report = Object.fromEntries(
    [...english].map(([screen, lines]) => [screen, [...lines].sort()])
  )
  writeFileSync(join(OUT, 'english.json'), JSON.stringify(report, null, 2), 'utf8')
})

let main: Page

test('пустой чат и левая полоса', async () => {
  main = await mainWindow(stand.get())
  // Набор переключает профиль автотестов в «Подробный» (`lib/app.ts`); снимки — в нашем
  // умолчании, «Простом».
  await main.evaluate(() =>
    window.localStorage.setItem('hermes.desktop.interfaceMode.v1', 'simple')
  )
  await main.reload()
  await main.waitForFunction(() => 'hermesDesktop' in window, undefined, { timeout: 60000 })
  await hideFirstRunSurfaces(main)
  await shot(main, '01-empty-chat')
  await openProject(stand.get(), main)
  await shot(main, '02-project-open')
})

test('оформление в настройках', async () => {
  const nav = main.locator('[data-slot="global-nav"]')
  await nav.getByText('Настройки', { exact: true }).click()
  await shot(main, '03-settings-home')
  await main.evaluate(() => {
    window.location.hash = '#/settings?tab=config:appearance'
  })
  await shot(main, '04-settings-appearance')
})

test('тёмная тема', async () => {
  // Как человек: «Тёмная» в оформлении, затем обратно в чаты.
  await main.getByText('Тёмная', { exact: true }).first().click()
  await main.locator('[data-slot="global-nav"]').getByText('Чаты', { exact: true }).click()
  await shot(main, '05-dark-chat')
})

test('наши разделы', async () => {
  const nav = main.locator('[data-slot="global-nav"]')
  const pages: Array<[string, string]> = [
    ['Входящие', '06a-inbox'],
    ['Библиотека', '06b-library'],
    ['Задачи проекта', '06-tasks'],
    ['Индекс', '07-index'],
    ['Память', '08-memory']
  ]
  for (const [label, name] of pages) {
    await nav.getByText(label, { exact: true }).click()
    await shot(main, name)
  }
  await nav.getByText(/^Проект: /).click()
  await shot(main, '09-project')
})

test('подробный режим: правая полоса, возможности, настройки агента', async () => {
  await main.evaluate(() => window.localStorage.removeItem('hermes.desktop.interfaceMode.v1'))
  await main.reload()
  await main.waitForFunction(() => 'hermesDesktop' in window, undefined, { timeout: 60000 })
  await hideFirstRunSurfaces(main)
  await main.locator('[data-slot="global-nav"]').getByText('Чаты', { exact: true }).click()
  await shot(main, '10-detailed-chat')
  for (const [hash, name] of [
    ['#/capabilities?tab=plugins', '11-capabilities-plugins'],
    ['#/capabilities?tab=skills', '12-capabilities-skills'],
    ['#/settings?agentProfile=default&panel=capabilities&tab=toolsets', '13-agent-tools'],
    ['#/settings', '14-settings-detailed'],
    ['#/cron', '15-routines'],
    ['#/agents', '16-agents']
  ] as const) {
    await main.evaluate((target) => {
      window.location.hash = target
    }, hash)
    await shot(main, name)
  }
  await main.evaluate(() => {
    window.location.hash = '#/'
  })
})
