// Tasks T137–T139 (UR55) on the REAL core with the free stub model: the files the agent
// leaves in a project open from its answer and from «Артефакты». The files are made by the
// same libraries the agent uses (`e2e/fixtures/make_agent_files.py`).
import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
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

const XLSX = 'workspace/График РД — по сроку первичной выдачи.xlsx'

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
    label: 'live-t138',
    withoutProviderKey: true,
    profileDir: profile
  })
  execFileSync(rootPython, [
    '-X',
    'utf8',
    join(desktopDir, 'e2e', 'fixtures', 'make_agent_files.py'),
    stand.projectDir,
    outside
  ])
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

const abs = (name: string): string => join(stand.projectDir, 'workspace', name).replace(/\\/g, '/')
const viewer = () => page.getByTestId('document-viewer')
const shot = (name: string) =>
  page.screenshot({ path: join(desktopDir, 'test-results', `${name}.png`) })
const link = (name: string) =>
  page
    .locator('.aui-md')
    .getByRole('button', { name, exact: true })
    .or(page.locator('.aui-md').getByRole('link', { name, exact: true }))
    .last()

/** The question stays pinned at the top and the composer at the bottom: the line is brought between
 *  them with the wheel, as a person does. A scroll by script the chat takes back to its end. */
async function openLink(name: string): Promise<void> {
  const chat = (await page.locator('[data-slot="aui_thread-viewport"]').last().boundingBox())!
  const middle = chat.y + chat.height / 2
  await page.mouse.move(chat.x + chat.width / 2, middle)
  await page.mouse.wheel(0, (await link(name).boundingBox())!.y - middle)
  await page.waitForTimeout(300)
  await link(name).click()
}

test('T138.1 every way to name a file becomes a link, every image is shown', async () => {
  model.answers.push(
    [
      'Готово, файлы:',
      '',
      `MEDIA:${abs('arbat-verified-main.png')}`,
      '',
      `![Схема узла](<${abs('Схема узла — вид А.png')}>)`,
      '',
      '![Относительная](workspace/relative.png)',
      '',
      `- [График с пробелами](<${XLSX}>)`,
      `- [График голый](${XLSX})`,
      `- [График проценты](${encodeURI(XLSX)})`,
      `- [Записка](<${abs('Записка КР.docx')}>)`,
      '- [Лист](<workspace/Лист 1.pdf>)',
      `- [Итоги](${abs('Итоги проверки.md')})`,
      '- [Картинка ссылкой](workspace/relative.png)',
      `- [Чужой](${join(outside, 'foreign.md').replace(/\\/g, '/')})`,
      '',
      `![Чужая картинка](${join(outside, 'foreign.png').replace(/\\/g, '/')})`
    ].join('\n')
  )
  await turn(page, 'Собери график и схемы')
  const answer = page.locator('.aui-md').last()
  await expect(answer).not.toContainText('blocked')
  await expect(answer).not.toContainText('](')
  await expect
    .poll(
      () =>
        answer
          .locator('img')
          .evaluateAll(
            (all) => all.filter((one) => (one as HTMLImageElement).naturalWidth === 480).length
          ),
      { timeout: 20_000 }
    )
    .toBe(4)
  // The notice about memory covers the answer; a person closes it too.
  await page.getByRole('button', { name: 'Закрыть уведомление' }).first().click()
  await shot('t138-answer')
  await record(test.info(), page)
})

test('T137/T138.2 a click opens the file', async () => {
  for (const [name, inside] of [
    ['График с пробелами', 'Разрезы'],
    ['Записка', 'Нагрузка на плиту — 4 кПа.'],
    ['График голый', 'Разрезы'],
    ['Итоги', 'Замечаний нет.'],
    ['График проценты', 'Разрезы']
  ]) {
    await openLink(name)
    await expect(viewer().getByText(inside).first(), name).toBeVisible({ timeout: 20_000 })
    if (name === 'График с пробелами') await shot('t137-book')
  }
  await openLink('Лист')
  await expect(viewer().locator('canvas').first()).toBeVisible({ timeout: 20_000 })
  await record(test.info(), page)
})

test('T138.2b a click on a picture opens it large; a link to a picture opens it', async () => {
  const answer = page.locator('.aui-md').last()
  await answer.getByRole('button', { name: 'Открыть изображение' }).first().click()
  const large = page.getByRole('dialog').locator('img')
  await expect
    .poll(() => large.first().evaluate((one) => (one as HTMLImageElement).naturalWidth))
    .toBe(480)
  await shot('t138-picture')
  await page.keyboard.press('Escape')
  await expect(page.getByRole('dialog')).toHaveCount(0)
})

test('T138.3 a file outside the project is refused in words', async () => {
  // A document outside is a card with its folder, not a link of the document window (T77).
  const answer = page.locator('.aui-md').last()
  await expect(answer.getByTitle(/foreign\.md$/)).toBeAttached()
  await answer.getByRole('button', { name: 'Открыть предпросмотр' }).click()
  await page.waitForTimeout(2000)
  await shot('t138-outside-card')
  await expect(page.getByText(/вне проекта/).first()).toBeVisible({ timeout: 10_000 })
  // The picture outside is not shown; «Открыть изображение» says why.
  await answer
    .getByText(/Открыть изображение/)
    .last()
    .click()
  await expect(page.getByText(/вне проекта/).last()).toBeVisible({ timeout: 10_000 })
  await shot('t138-outside')
  const read = await page.evaluate(
    async (paths) => {
      const bridge = (
        window as unknown as {
          hermesDesktop: { readFileDataUrl: (path: string) => Promise<string> }
        }
      ).hermesDesktop
      return Promise.all(
        paths.map((path) =>
          bridge.readFileDataUrl(path).then(
            () => 'read',
            () => 'refused'
          )
        )
      )
    },
    [
      join(outside, 'foreign.png'),
      join(stand.projectDir, '.aecpilot', 'project.json'),
      join(stand.projectDir, 'workspace', 'relative.png')
    ]
  )
  expect(read).toEqual(['refused', 'refused', 'read'])
})

test('T139 the library lists the files of the chat, shows and opens them', async () => {
  model.plan.push({
    name: 'write_file',
    arguments: { path: 'workspace/Отчёт агента.md', content: '# Отчёт агента\n\nВсё сходится.\n' }
  })
  model.answers.push(
    'Сохранил отчёт и схему в `workspace/relative.png`, норма — https://example.com/sp63'
  )
  await turn(page, 'Запиши отчёт')
  await page.getByRole('button', { name: 'Библиотека', exact: true }).first().click()
  const library = page.getByRole('region', { name: 'Библиотека' })
  await expect(library.getByText('Отчёт агента.md').first()).toBeVisible({ timeout: 30_000 })
  for (const name of [
    'График РД — по сроку первичной выдачи.xlsx',
    'Записка КР.docx',
    'Итоги проверки.md',
    'Лист 1.pdf'
  ]) {
    await expect(library.getByText(name).first(), name).toBeVisible()
  }
  await expect(library).not.toContainText('%D0')
  await expect
    .poll(
      () =>
        library
          .locator('img')
          .evaluateAll(
            (all) => all.filter((one) => (one as HTMLImageElement).naturalWidth > 0).length
          ),
      { timeout: 20_000 }
    )
    .toBeGreaterThanOrEqual(3)
  await shot('t139-library')
  await library.getByText('График РД — по сроку первичной выдачи.xlsx').first().click()
  await page.waitForTimeout(3000)
  await shot('t139-open')
  await expect(viewer().getByText('Разрезы').first()).toBeVisible({ timeout: 20_000 })
  // From a file back to the chat it was made in: the chat's name in its row.
  await library
    .getByRole('button', { name: /^Готово / })
    .first()
    .click()
  await expect(library).toHaveCount(0)
  await expect(page.locator('.aui-md').filter({ hasText: 'Готово, файлы:' })).toBeVisible({
    timeout: 20_000
  })
  await shot('t139-chat')
  await record(test.info(), page)
})
