// Task T127 (UR70): memory embeds with the app's own local model. The window's half of the
// path: the choice in «Индекс и память», the question before the facts are re-embedded, and the
// memory settings the core reads next. The core's half (re-embedding on the real Mem0) is
// `runtime/mem0-move-probe.py`; measuring the width, `local-embeddings-debt.test.ts`. The model
// here is a stand-in that was already started once, so nothing is downloaded or paid.

import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { expect, test } from '@playwright/test'

import { hideFirstRunSurfaces, mainWindow, openProject, standFixture } from '../lib/app'
import { record } from '../lib/evidence'

test.describe.configure({ mode: 'serial' })

const home = mkdtempSync(join(tmpdir(), 'aecpilot-e2e-home-'))
const stand = standFixture({
  mode: 'mock',
  label: 'blocks-t127-memory',
  profileDir: home
})
const WIDTH = 6
const PORT = 47831

const json = (name: string): Record<string, unknown> =>
  JSON.parse(readFileSync(join(home, name), 'utf-8')) as Record<string, unknown>

/** The memory settings as text; empty until the app has written them. */
const memorySettings = (): string =>
  existsSync(join(home, 'mem0.json')) ? readFileSync(join(home, 'mem0.json'), 'utf-8') : ''

test.beforeAll(() => {
  writeFileSync(
    join(home, 'config.yaml'),
    'model:\n  provider: gemini\n  default: gemini-3.8-flash\n'
  )
  const model = join(home, 'stand-in.gguf')
  writeFileSync(model, 'GGUF')
  mkdirSync(join(home, 'aec'), { recursive: true })
  writeFileSync(
    join(home, 'aec', 'local-embeddings.json'),
    JSON.stringify({
      model: { id: 'stand-in', path: model, source: 'file', dims: WIDTH },
      port: PORT,
      key: '0123456789abcdef'.repeat(4)
    })
  )
})

test.afterAll(() => {
  rmSync(home, { recursive: true, force: true, maxRetries: 5, retryDelay: 500 })
})

test('T127.1 память на локальной модели: вопрос до пересчёта, затем настройка доходит до ядра', async () => {
  const page = await mainWindow(stand.get())
  await hideFirstRunSurfaces(page)
  await openProject(stand.get(), page)
  // До выбора память пишет провайдер агента.
  await expect.poll(memorySettings, { timeout: 30000 }).toContain('gemini-embedding-2')

  await page
    .getByRole('button', { name: /^Настройки/ })
    .first()
    .click()
  await page
    .getByTestId('settings-home')
    .getByRole('button', { name: /^Индекс и память/ })
    .click()
  const dialog = page.getByRole('dialog', { name: 'Индекс и память' })
  await dialog.getByLabel('Отдельный провайдер для памяти').click()
  await dialog.getByLabel('Эмбеддинги памяти — локальной моделью на этом компьютере').click()
  await expect(dialog.getByText('stand-in').first()).toBeVisible()
  await record(test.info(), page)
  await dialog.getByRole('button', { name: 'Сохранить выбор' }).click()
  await expect(dialog.getByText(/«stand-in» пересчитает все запомненные факты/)).toBeVisible()
  await dialog.getByRole('button', { name: 'Сохранить всё равно' }).click()

  await expect.poll(memorySettings, { timeout: 30000 }).toContain('mem0-stand-in')
  expect(json('aec-providers.json').memory).toEqual({
    provider: 'agent',
    embedding_provider: 'local'
  })
  const oss = json('mem0.json').oss as Record<
    'embedder' | 'llm',
    { config: Record<string, unknown> }
  >
  expect(oss.embedder.config).toEqual({
    model: 'stand-in',
    embedding_dims: WIDTH,
    openai_base_url: `http://127.0.0.1:${PORT}/v1`,
    api_key_env: 'AEC_LOCAL_EMBEDDINGS_KEY'
  })
  // Факты по-прежнему пишет провайдер агента.
  expect(oss.llm.config.api_key_env).toBe('GEMINI_API_KEY')
})
