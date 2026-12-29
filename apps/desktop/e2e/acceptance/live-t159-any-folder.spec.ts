// Task T159 (UR87) on the REAL core with the free stub model: a document the agent left in a
// folder of the project opens from the chat whatever the folder is called — from the line of
// the answer and from the table of changed files under it.
import { execFileSync } from 'node:child_process'
import {
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  unlinkSync,
  writeFileSync
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { expect, test, type Page } from '@playwright/test'

import {
  desktopDir,
  hideFirstRunSurfaces,
  launchStand,
  mainWindow,
  openProject,
  rootPython,
  type Stand
} from '../lib/app'
import { prepareProfile, removeProfile, stopProfileGateway } from '../lib/core'
import { record } from '../lib/evidence'
import { startStubModel, type StubModel } from '../lib/stub-model'
import { turn } from '../lib/turn'

test.describe.configure({ mode: 'serial' })

const FOLDERS = [
  'Отчёт КР',
  'Том 5 (КР) [рев. 2]',
  'Скидка 50% и 100%20',
  'Объект №7 # план',
  'ул. Ленина, д. 5/Раздел КР',
  "Папка_с_чертой_ & О'Нил"
]

let model: StubModel
let profile = ''
let stand: Stand
let page: Page
let outside = ''

test.beforeAll(async () => {
  test.setTimeout(400_000)
  model = await startStubModel()
  profile = prepareProfile({ withoutProviderKey: true })
  const config = join(profile, 'config.yaml')
  writeFileSync(
    config,
    readFileSync(config, 'utf-8').replace(
      /^model:\r?\n(?:[ \t]+.*\r?\n)+/m,
      `${model.configYaml}\n`
    )
  )
  outside = mkdtempSync(join(tmpdir(), 'aecpilot-e2e-outside-'))
  stand = await launchStand({
    mode: 'live',
    label: 'live-t159',
    withoutProviderKey: true,
    profileDir: profile
  })
  const { projectDir } = stand
  execFileSync(rootPython, [
    '-X',
    'utf8',
    join(desktopDir, 'e2e', 'fixtures', 'make_agent_files.py'),
    projectDir,
    outside
  ])
  for (const folder of FOLDERS) {
    mkdirSync(join(projectDir, folder), { recursive: true })
    const from = (name: string): string => join(projectDir, 'workspace', name)
    copyFileSync(from('Записка КР.docx'), join(projectDir, folder, 'Записка КР.docx'))
    copyFileSync(
      from('График РД — по сроку первичной выдачи.xlsx'),
      join(projectDir, folder, 'смета.xlsx')
    )
    copyFileSync(from('Лист 1.pdf'), join(projectDir, folder, 'Лист 1.pdf'))
  }
  page = await mainWindow(stand)
  await hideFirstRunSurfaces(page)
  await openProject(stand, page)
})

test.afterAll(async () => {
  test.setTimeout(200_000)
  await stand?.close()
  if (profile) {
    stopProfileGateway(profile)
    removeProfile(profile)
  }
  await model?.close()
  if (outside) rmSync(outside, { recursive: true, force: true })
})

const viewer = () => page.getByTestId('document-viewer')
const shot = (name: string) =>
  page.screenshot({ path: join(desktopDir, 'test-results', `${name}.png`) })
/** «Файл: смета.xlsx» — the kind of the file, then its whole name. */
const called = (name: string): RegExp =>
  new RegExp(`(^|: )${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`)
const link = (name: string) =>
  page
    .locator('.aui-md')
    .last()
    .getByRole('button', { name: called(name) })
    .or(
      page
        .locator('.aui-md')
        .last()
        .getByRole('link', { name: called(name) })
    )
    .last()

for (const [index, folder] of FOLDERS.entries()) {
  test(`T159.1 a folder called «${folder}»`, async () => {
    const mark = `Проверено в папке ${index + 1}.`
    model.plan.push({
      name: 'write_file',
      arguments: { path: `${folder}/Отчёт агента.md`, content: `# Отчёт агента\n\n${mark}\n` }
    })
    model.answers.push(
      [
        'Готово, файлы:',
        '',
        `MEDIA:${folder}/Записка КР.docx`,
        '',
        `Таблица: MEDIA:${folder}/смета.xlsx`,
        '',
        `MEDIA:${folder.replaceAll('/', '\\')}\\Лист 1.pdf`
      ].join('\n')
    )
    await turn(page, `Запиши отчёт ${index + 1}`)
    const answer = page.locator('.aui-md').last()
    await expect(answer).not.toContainText('MEDIA:')
    if (index === 0) {
      const notice = page.getByRole('button', { name: 'Закрыть уведомление' }).first()
      if (await notice.isVisible()) await notice.click()
    }

    await link('Записка КР.docx').click()
    await expect(viewer().getByText('Нагрузка на плиту — 4 кПа.').first()).toBeVisible({
      timeout: 20_000
    })
    await link('смета.xlsx').click()
    await expect(viewer().getByText('Разрезы').first()).toBeVisible({ timeout: 20_000 })
    await link('Лист 1.pdf').click()
    await expect(viewer().locator('canvas').first()).toBeVisible({ timeout: 20_000 })

    // The table of changed files under the answer.
    expect(model.results.at(-1), 'the file was written').not.toMatch(/error/i)
    await page
      .locator('[data-slot=aui_changed-files]')
      .last()
      .getByRole('button', { name: 'Отчёт агента.md' })
      .first()
      .click()
    await expect(viewer().getByText(mark).first()).toBeVisible({ timeout: 20_000 })
    await page.getByTestId('changed-file-preview').last().click()
    await shot(`t159-folder-${index + 1}`)
    await expect(page.getByText(mark).last()).toBeVisible({ timeout: 20_000 })
    await expect(page.getByText('Предпросмотр недоступен')).toHaveCount(0)
    await record(test.info(), page)
  })
}

test('T162 a link around a MEDIA tag is one link, and opens the column that was closed', async () => {
  const path = join(stand.projectDir, 'Отчёт КР', 'Записка КР.docx').replace(/\\/g, '/')
  model.answers.push(`Готово: [Пояснительная записка](MEDIA:${path}) — проверьте.`)
  await turn(page, 'Дай ссылку на записку')
  const answer = page.locator('.aui-md').last()
  await expect(answer).toContainText('— проверьте.')
  await expect(answer).not.toContainText('](')
  await expect(answer).not.toContainText('MEDIA:')
  await page.locator('[data-slot="aec-hide-project-column"]').click()
  await expect(viewer()).toBeHidden()
  await shot('t162-link')
  await answer.getByText('Пояснительная записка').click()
  await expect(viewer().getByText('Нагрузка на плиту — 4 кПа.').first()).toBeVisible({
    timeout: 20_000
  })
})

test('T159.2 a file that is gone and a file outside the project are refused in words', async () => {
  unlinkSync(join(stand.projectDir, 'Отчёт КР', 'смета.xlsx'))
  for (const folder of FOLDERS) {
    rmSync(join(stand.projectDir, folder, 'смета.xlsx'), { force: true })
  }
  model.answers.push(
    [
      'MEDIA:Отчёт КР/смета.xlsx',
      '',
      `MEDIA:${join(outside, 'foreign.md').replace(/\\/g, '/')}`
    ].join('\n')
  )
  await turn(page, 'Покажи смету')
  await link('смета.xlsx').click()
  await page.waitForTimeout(1500)
  await shot('t159-missing')
  await expect(page.getByText(/не найден|нет на диске|нет такого файла/i).first()).toBeVisible({
    timeout: 10_000
  })
  await expect(page.locator('.aui-md').last()).toContainText('foreign.md')
  await record(test.info(), page)
})
