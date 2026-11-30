// Task T109 on the mock (owner 2026-11-30, PRODUCT UR23): the skills and plugins catalogs
// on «Возможности» load as in upstream Hermes. The window's CSP used to refuse the list
// (`connect-src` fell back to `'self'`) and the cards' pictures, so in 0.1.0 the hub was a
// white frame. NETWORK: the list comes from `nousresearch.github.io`, as for a person — the
// run needs the internet, like the person does.

import { expect, test, type Page } from '@playwright/test'

import { hideFirstRunSurfaces, mainWindow, openProject, standFixture } from '../lib/app'

test.describe.configure({ mode: 'serial' })

const stand = standFixture({ mode: 'mock', label: 'blocks-t109' })

const CATALOG_HOSTS =
  /nousresearch\.github\.io|hermes-agent\.nousresearch\.com|github(usercontent)?\.com/
const cspRefusals: string[] = []

/** Status of each catalog list the window fetched; the plugins list is prefetched while
 *  the skills tab is open, so a listener per tab would miss it. */
const listStatus = new Map<string, number>()

function watch(page: Page): void {
  page.on('console', (message) => {
    const text = message.text()
    if (/Content Security Policy/i.test(text) && CATALOG_HOSTS.test(text)) cspRefusals.push(text)
  })
  page.on('response', (response) => {
    const list = /\/hermes-agent\/docs\/api\/(skills|plugins)\.json/.exec(response.url())
    if (list) listStatus.set(list[1], response.status())
  })
}

async function openTab(page: Page, kind: 'skills' | 'plugins'): Promise<void> {
  await page.evaluate((tab) => {
    window.location.hash = tab === 'skills' ? '#/capabilities' : '#/capabilities?tab=plugins'
  }, kind)
  await expect
    .poll(() => listStatus.get(kind), { message: `the ${kind} list arrives`, timeout: 60_000 })
    .toBe(200)
}

test('T109.1 каталог навыков загружается, окно ничего не отбивает', async () => {
  test.setTimeout(180_000)
  const page = await mainWindow(stand.get())
  watch(page)
  await hideFirstRunSurfaces(page)
  await openProject(stand.get(), page)
  await openTab(page, 'skills')
  await expect(page.locator('[data-catalog-card]').first()).toBeVisible({ timeout: 60_000 })
  expect(cspRefusals).toEqual([])
})

test('T109.2 каталог плагинов: карточки и их картинки с GitHub', async () => {
  test.setTimeout(180_000)
  const page = await mainWindow(stand.get())
  await openTab(page, 'plugins')
  const cards = page.locator('[data-catalog-card]')
  await expect(cards.first()).toBeVisible({ timeout: 60_000 })
  expect(
    await cards.count(),
    'the catalog shows many plugins, not only installed ones'
  ).toBeGreaterThan(10)

  // Pictures the window shows from GitHub hosts decode (a refused one has no width).
  const remote = page.locator('[data-catalog-card] img[src*="github"]')
  if ((await remote.count()) > 0) {
    await expect
      .poll(
        () => remote.first().evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth),
        { timeout: 30_000 }
      )
      .toBeGreaterThan(0)
  }
  expect(cspRefusals).toEqual([])

  await page.evaluate(() => {
    window.location.hash = '#/'
  })
})
