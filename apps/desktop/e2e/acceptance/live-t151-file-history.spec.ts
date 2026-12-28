// Task T151 (UR80) on the REAL core with the free stub model: the versions the core keeps before
// the agent's edits are seen, compared and restored from our viewer, and a report goes to Word on
// the libraries of the payload.
import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'

import { expect, test } from '@playwright/test'

import { desktopDir, rootPython } from '../lib/app'
import { record } from '../lib/evidence'
import { launchStubStand, type StubStand } from '../lib/stub-stand'
import { turn } from '../lib/turn'

test.describe.configure({ mode: 'serial' })

const FOLDER = 'Отчёт КР'
const FILE = 'Записка по плите.md'
const REPORT = (mark: string): string =>
  [
    '# Записка по плите',
    '',
    `Класс бетона — ${mark} [src: s1/ТУ на плиту.pdf#p12](#cite), см. [[Плита П1]].`,
    '',
    '| Марка | Количество |',
    '| ----- | ---------- |',
    '| К1    | 12         |',
    ''
  ].join('\n')

let at: StubStand
const viewer = () => at.page.getByTestId('document-viewer')
const path = () => join(at.stand.projectDir, FOLDER, FILE)
const shot = (name: string) =>
  at.page.screenshot({ path: join(desktopDir, 'test-results', `${name}.png`) })

test.beforeAll(async () => {
  test.setTimeout(400_000)
  at = await launchStubStand('live-t151')
})
test.afterAll(async () => {
  test.setTimeout(200_000)
  await at?.close()
})

test('T151.1 the version before the agent edit is compared and restored', async () => {
  const { model, page } = at
  for (const mark of ['B25', 'B30']) {
    model.plan.push({
      name: 'write_file',
      arguments: { path: `${FOLDER}/${FILE}`, content: REPORT(mark) }
    })
    model.answers.push(`Записал ${mark}.`)
    await turn(page, `Запиши записку: ${mark}`)
  }
  await page
    .locator('[data-slot=aui_changed-files]')
    .last()
    .getByRole('button', { name: FILE })
    .first()
    .click()
  await expect(viewer().getByText(/B30/).first()).toBeVisible({ timeout: 20_000 })
  await viewer().getByRole('button', { name: 'История версий' }).click()
  const dialog = page.getByRole('dialog')
  await expect(dialog.getByText('Перед изменением файла').first()).toBeVisible({ timeout: 20_000 })
  await expect(dialog).not.toContainText('Hermes')
  await dialog.getByText('Перед изменением файла').first().click()
  await expect(dialog.getByText(/B25/).first()).toBeVisible({ timeout: 20_000 })
  await shot('t151-history')
  await dialog.getByRole('button', { name: 'Восстановить эту версию' }).click()
  await page
    .getByRole('button', { name: /^Восстановить/ })
    .last()
    .click()
  await expect.poll(() => readFileSync(path(), 'utf-8'), { timeout: 20_000 }).toContain('B25')
  await page.keyboard.press('Escape')
  await expect(viewer().getByText(/B25/).first()).toBeVisible({ timeout: 20_000 })
  await shot('t151-restored')
  await record(test.info(), page)
})

test('T151.2 a report goes to Word with its table, without machine citations', async () => {
  const { page } = at
  const disk = readFileSync(path(), 'utf-8')
  await viewer().getByRole('button', { name: 'Экспорт' }).click()
  const menu = page.getByTestId('report-export-menu')
  await expect(menu.locator('[data-format=docx]')).toBeEnabled({ timeout: 60_000 })
  await shot('t151-export-menu')
  await menu.getByTestId('report-export-run').click()
  const folder = join(at.stand.projectDir, FOLDER, 'Записка по плите-export')
  await expect
    .poll(() => (existsSync(folder) ? readdirSync(folder).join() : ''), { timeout: 60_000 })
    .toContain('.docx')
  await expect(page.getByText('Отчёт экспортирован').first()).toBeVisible({ timeout: 20_000 })
  await shot('t151-exported')
  const docx = readdirSync(folder).find((name) => name.endsWith('.docx'))!
  const said = execFileSync(
    rootPython,
    [
      '-X',
      'utf8',
      '-c',
      'import docx,sys; d=docx.Document(sys.argv[1]); print("\\n".join(p.text for p in d.paragraphs)); print([[c.text for c in r.cells] for t in d.tables for r in t.rows])',
      join(folder, docx)
    ],
    { encoding: 'utf-8' }
  )
  expect(said).toContain('Класс бетона — B25 (ТУ на плиту.pdf, с. 12), см. Плита П1.')
  expect(said).toContain("['К1', '12']")
  expect(readFileSync(path(), 'utf-8'), 'the document itself is not touched').toBe(disk)

  await page.getByRole('button', { name: 'Открыть копию' }).click()
  await page.waitForTimeout(2500)
  await shot('t151-open-copy')
  await expect(page.getByText('Предпросмотр недоступен')).toHaveCount(0)
  await record(test.info(), page)
})
