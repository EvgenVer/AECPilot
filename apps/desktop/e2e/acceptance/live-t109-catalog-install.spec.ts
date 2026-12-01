// Task T109 on the live stand (owner 2026-11-30, PRODUCT UR23): a person installs a skill and
// a plugin from the catalogs on «Возможности», as in upstream Hermes. The real core downloads
// them into the temporary profile. No provider key and no model calls: free. NETWORK: the
// catalog lists, the skill and the plugin come from GitHub, as for a person.
//
// What this caught (2026-11-30): the plugin dialog sent nothing to the core — our bridge
// answered «probe the repository in Electron» with a refusing stand-in — and a slow install
// (the core builds the plugin's Python dependencies) ended in an error instead of «may still
// be installing», because our client worded the timeout differently from the donor's.

import { expect, test, type Page } from '@playwright/test'
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

import { hideFirstRunSurfaces, mainWindow, openProject, standFixture } from '../lib/app'

test.describe.configure({ mode: 'serial' })

const stand = standFixture({
  mode: 'live',
  label: 'live-t109-catalog-install',
  withoutProviderKey: true
})

/** A small skill from GitHub (Anthropic's skills repository, indexed by skills.sh). */
const SKILL = 'brand-guidelines'
/** An official plugin with only an agent half and Python dependencies to build. */
const PLUGIN = 'mcp-serve'

function profileEntries(folder: string): string[] {
  const dir = join(stand.get().profileDir!, folder)
  return existsSync(dir) ? readdirSync(dir) : []
}

async function openCatalog(page: Page, tab: 'skills' | 'plugins'): Promise<void> {
  await page.evaluate((target) => {
    window.location.hash = target === 'skills' ? '#/capabilities' : '#/capabilities?tab=plugins'
  }, tab)
  await expect(page.locator('[data-catalog-card]').first()).toBeVisible({ timeout: 120_000 })
}

test('T109.3 навык из каталога ставится в профиль ядра', async () => {
  test.setTimeout(300_000)
  const page = await mainWindow(stand.get())
  await hideFirstRunSurfaces(page)
  await openProject(stand.get(), page)
  expect(profileEntries('skills')).not.toContain(SKILL)

  await openCatalog(page, 'skills')
  await page.getByLabel('Поиск навыков').fill(SKILL)
  await page
    .getByRole('button', { name: `Добавить ${SKILL}` })
    .first()
    .click()

  // The confirmation names the source and what the skill may reach, then installs.
  const dialog = page.getByRole('dialog')
  await expect(dialog).toContainText('Источник:', { timeout: 90_000 })
  await dialog.getByRole('button', { name: 'Установить' }).click()

  await expect.poll(() => profileEntries('skills').includes(SKILL), { timeout: 120_000 }).toBe(true)
  expect(profileEntries(join('skills', SKILL))).toContain('SKILL.md')
  // The dialog closes once the core answers; left open, it covers the next catalog.
  await expect(dialog).toHaveCount(0, { timeout: 60_000 })
})

test('T109.4 плагин из каталога: ядро проверяет его и ставит включённым', async () => {
  test.setTimeout(600_000)
  const page = await mainWindow(stand.get())
  await page.evaluate(() => {
    window.location.hash = '#/'
  })
  expect(profileEntries('plugins')).not.toContain(PLUGIN)

  await openCatalog(page, 'plugins')
  await page.getByLabel('Поиск плагинов').fill(PLUGIN)
  // The card's button waits for the list of installed plugins. Right after the skill install
  // that list once took the core longer than the window's 30 s (2026-12-01): the window says
  // so and offers «Попробовать снова», which a person would press — and so does this test,
  // saying it did.
  const add = page
    .getByRole('button', { name: new RegExp(`^(Добавить|Установить) ${PLUGIN}`) })
    .first()
  const retry = page.getByRole('button', { name: 'Попробовать снова' })
  await expect
    .poll(
      async () => {
        if (await add.isEnabled()) return true
        if (await retry.isVisible()) {
          console.log('[T109.4] the installed-plugins list timed out; pressing «Попробовать снова»')
          await retry.click()
        }
        return false
      },
      { timeout: 180_000, intervals: [5_000] }
    )
    .toBe(true)
  await add.click()

  const dialog = page.getByRole('dialog')
  const install = dialog.getByRole('button', { name: 'Установить' })
  await expect(install).toBeEnabled({ timeout: 120_000 })
  await install.click()

  // The core clones the plugin at the catalog's pin, builds its dependencies and enables it.
  // That may outlast the dialog's own 120 s wait: then it says the install may still be
  // running — never an error with «Повторить».
  await expect
    .poll(
      () => {
        const config = readFileSync(join(stand.get().profileDir!, 'config.yaml'), 'utf8')
        return profileEntries('plugins').includes(PLUGIN) && config.includes(`- ${PLUGIN}`)
      },
      { timeout: 420_000, intervals: [5_000] }
    )
    .toBe(true)
  await expect(dialog.getByRole('button', { name: 'Повторить' })).toHaveCount(0)
  await expect(dialog).not.toContainText('timed out')
  expect(profileEntries(join('plugins', PLUGIN))).toContain('plugin.yaml')
})
