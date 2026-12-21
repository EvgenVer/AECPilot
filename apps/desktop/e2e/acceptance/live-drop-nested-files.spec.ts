// Owner's remarks 2026-12-21 on the REAL core with the free stub model:
//   1. a file dragged into the chat from outside the project («Вопросы.txt», a `.docx`) was
//      refused with «Could not attach» — only pictures got through;
//   2. a file the agent delivered as `MEDIA:<path>` from a project folder whose name has a
//      space would not open: «Файла нет на диске».
// The drop is a real one, through the browser's drag protocol with files on disk, so the
// window gets the same `File` objects Explorer gives it.
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { expect, test, type Page } from '@playwright/test'

import {
  desktopDir,
  hideFirstRunSurfaces,
  launchStand,
  mainWindow,
  openProject,
  type Stand
} from '../lib/app'
import { prepareProfile, removeProfile, stopProfileGateway } from '../lib/core'
import { record } from '../lib/evidence'
import { startStubModel, type StubModel } from '../lib/stub-model'
import { turn } from '../lib/turn'

test.describe.configure({ mode: 'serial' })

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
  outside = mkdtempSync(join(tmpdir(), 'aecpilot-e2e-drop-'))
  stand = await launchStand({
    mode: 'live',
    label: 'live-drop-nested',
    withoutProviderKey: true,
    profileDir: profile
  })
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

const shot = (name: string) =>
  page.screenshot({ path: join(desktopDir, 'test-results', `${name}.png`) })

/** Drags files from disk onto the composer as Explorer does. */
async function dropFiles(paths: string[]): Promise<void> {
  const box = await page.getByRole('textbox', { name: /Message|Сообщение/ }).boundingBox()
  if (!box) throw new Error('no composer')
  const x = box.x + box.width / 2
  const y = box.y + box.height / 2
  const cdp = await page.context().newCDPSession(page)
  const data = { items: [], files: paths, dragOperationsMask: 1 }
  for (const type of ['dragEnter', 'dragOver', 'drop'] as const) {
    await cdp.send('Input.dispatchDragEvent', { type, x, y, data })
  }
  await cdp.detach()
}

test('a file dropped from outside the project is attached and its text reaches the model', async () => {
  const txt = join(outside, 'Вопросы.txt')
  writeFileSync(txt, 'Вопрос 1: шаг рядов 450 мм?\n', 'utf-8')
  const inside = join(stand.projectDir, 'Исходные данные', 'Задание КЖ.txt')
  mkdirSync(join(stand.projectDir, 'Исходные данные'), { recursive: true })
  writeFileSync(inside, 'Класс бетона B25.\n', 'utf-8')

  // The notice about memory covers the composer; a person closes it too.
  await page.getByRole('button', { name: 'Закрыть уведомление' }).first().click()
  await dropFiles([txt, inside])
  const chips = page.locator('[data-slot="composer-attachments"]')
  await expect(chips.getByText('Вопросы.txt')).toBeVisible({ timeout: 20_000 })
  await expect(chips.getByText('Задание КЖ.txt')).toBeVisible()
  await expect(page.getByText(/Could not attach|Не удалось приложить/)).toHaveCount(0)
  await shot('drop-chips')

  model.answers.push('Прочитал оба файла.')
  await turn(page, 'Ответь на вопросы из файла')
  const prompt = model.prompts.at(-1) ?? ''
  expect(prompt, 'the text of the file from outside').toContain('шаг рядов 450 мм')
  expect(prompt, 'the text of the file of the project').toContain('Класс бетона B25')
  await expect(page.getByText(/Could not attach|Не удалось приложить/)).toHaveCount(0)
  await record(test.info(), page)
})

test('a drawing delivered by MEDIA: from a folder with a space opens its card on the real file', async () => {
  const folder = join(stand.projectDir, 'Расчёты КЖ', 'Узлы торца')
  mkdirSync(folder, { recursive: true })
  const dwg = join(folder, 'рамка торца.dwg')
  writeFileSync(dwg, 'AC1032')
  model.answers.push(['Рамки готовы.', '', `MEDIA:${dwg}`].join('\n'))
  await turn(page, 'Сделай рамки')

  const answer = page.locator('.aui-md').last()
  const card = answer.getByTitle(dwg)
  // In the narrow chat column of the test window the name itself is squeezed to nothing.
  await expect(card).toBeAttached({ timeout: 20_000 })
  await expect(answer).not.toContainText('КЖ\\Узлы торца\\рамка торца.dwg')
  // The card offers the folder of a file that is there — not «Предпросмотр недоступен».
  await expect(answer.getByRole('button', { name: 'Открыть содержащую папку' })).toBeVisible()
  const resolved = await page.evaluate(async (target) => {
    const bridge = (
      window as unknown as {
        hermesDesktop: {
          normalizePreviewTarget: (t: string) => Promise<{ path?: string } | null>
        }
      }
    ).hermesDesktop
    return (await bridge.normalizePreviewTarget(target))?.path ?? null
  }, dwg)
  expect(resolved).toBe(dwg)
  await shot('media-nested-card')

  await page.getByRole('button', { name: 'Библиотека', exact: true }).first().click()
  const library = page.getByRole('region', { name: 'Библиотека' })
  await expect(library.getByText('рамка торца.dwg').first()).toBeVisible({ timeout: 30_000 })
  await expect(library.getByText(/^Расчёты$/)).toHaveCount(0)
  await shot('media-nested-library')
  await record(test.info(), page)
})
