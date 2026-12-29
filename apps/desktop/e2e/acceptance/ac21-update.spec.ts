// Task T156 (AC21): what a person has in 0.3.0 is still there after the installer of the new
// version ran over it. Two halves of one run on the INSTALLED program and its own `data` folder:
//
//   AEC_E2E_INSTALLED=<root> AEC_E2E_UPDATE=seed   — on the old version, puts the data in;
//   (the installer of the new version over the same folder)
//   AEC_E2E_INSTALLED=<root> AEC_E2E_UPDATE=check AEC_E2E_VERSION=0.4.0 — reads it back.
//
// Free: the model is the stub, the vectors come from the local bge-m3. `AEC_E2E_GGUF_CACHE` —
// the folder with the model file, so that it is not downloaded each time.
import { execFileSync } from 'node:child_process'
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { basename, dirname, join } from 'node:path'

import { _electron, expect, test, type ElectronApplication, type Page } from '@playwright/test'

import { hideFirstRunSurfaces, killProcessTree, settleRenameSplash } from '../lib/app'
import { startStubModel, type StubModel } from '../lib/stub-model'
import { recordChatEvents, turn } from '../lib/turn'

test.describe.configure({ mode: 'serial' })

const root = process.env.AEC_E2E_INSTALLED ?? ''
const phase = process.env.AEC_E2E_UPDATE ?? ''
const cache = process.env.AEC_E2E_GGUF_CACHE
const GGUF = 'bge-m3-Q8_0.gguf'
const PORT = 18_734

const profile = join(root, 'data', 'profile')
const beside = join(dirname(root), `${basename(root)} проект`)
const project = join(beside, 'Жилой дом 7')
const source = join(beside, 'Исходные данные')
const seededFile = join(beside, 'seeded.json')

const CHAT = 'Запиши расчётную нагрузку щита ЩС-1'
const FACT = 'ГИП проекта — Петров, класс бетона плиты В30'
const NOTE = 'Веду раздел КЖ, отвечай коротко'
const TASK = 'Проверить армирование плиты П1'
const CANVAS = 'Схема узлов'
const JOB = 'Сводка по пятницам'
const REPORT = 'Расчёты КЖ (1 этап)/Нагрузки.md'

let app: ElectronApplication
let page: Page
let model: StubModel

interface CronJob {
  id: string
  name?: string
  schedule_display?: string
  schedule?: unknown
  enabled?: boolean
}

const api = <T>(path: string, method = 'GET', body?: unknown): Promise<T> =>
  page.evaluate(
    (request) =>
      (
        window as unknown as { hermesDesktop: { api: (r: unknown) => Promise<unknown> } }
      ).hermesDesktop.api(request),
    { path, method, body }
  ) as Promise<T>

async function start(): Promise<void> {
  // The program finds its folders itself: nothing of the checkout's may point elsewhere.
  const env = Object.fromEntries(
    Object.entries(process.env).filter(([key]) => !/^(AEC_|HERMES_|ELECTRON_)/.test(key))
  ) as Record<string, string>
  app = await _electron.launch({
    executablePath: join(root, 'AECPilot.exe'),
    args: [],
    cwd: root,
    env,
    timeout: 300_000
  })
  page = await app.firstWindow({ timeout: 300_000 })
  await page.waitForFunction(() => Boolean(window.aecpilot), undefined, { timeout: 60_000 })
  await settleRenameSplash(page)
  await hideFirstRunSurfaces(page)
  await expect
    .poll(
      () => page.evaluate(() => window.aecpilot.getGatewayState().then((s) => JSON.stringify(s))),
      { timeout: 300_000, intervals: [2000], message: 'ядро готово' }
    )
    .toContain('ready')
}

/** The project of the last run opens by itself; its window brings the bridge to the core. */
async function projectWindow(): Promise<void> {
  await page.waitForFunction(() => 'hermesDesktop' in window, undefined, { timeout: 120_000 })
}

/** The welcome of the first run comes up some seconds later over the open chat; it is marked as
 *  seen, as `settleRenameSplash` does with its neighbour. */
async function openChats(): Promise<void> {
  await page.evaluate(() => {
    const key = 'hermes.desktop.guidance.v1'
    const ledger = JSON.parse(localStorage.getItem(key) ?? '{}') as Record<string, unknown>
    localStorage.setItem(key, JSON.stringify({ ...ledger, firstTimeSplash: 'seen' }))
    location.hash = '#/'
  })
  await page.reload()
  await projectWindow()
  await hideFirstRunSurfaces(page)
  await expect(page.getByRole('textbox', { name: /Message|Сообщение/ })).toBeVisible({
    timeout: 60_000
  })
}

/** The processes started from the installed folder, by name. */
function running(): string {
  const script = `(Get-Process | Where-Object { $_.Path -like '${root}\\*' } | ForEach-Object Name) -join ','`
  return execFileSync('powershell.exe', ['-NoProfile', '-Command', script], {
    encoding: 'utf8'
  }).trim()
}

async function stop(): Promise<void> {
  const pid = app?.process().pid
  await Promise.race([
    app?.close().catch(() => undefined),
    new Promise((resolve) => setTimeout(resolve, 60_000))
  ])
  killProcessTree(pid)
  // The program ends its own core; what is left of this folder would hold its files.
  await expect
    .poll(running, { timeout: 60_000, intervals: [2000], message: 'процессы установки вышли' })
    .toBe('')
}

/** The stub instead of a paid model — in the installed program's own settings file. */
function useStub(): void {
  const file = join(profile, 'config.yaml')
  const yaml = readFileSync(file, 'utf-8').replace(/^model:.*\r?\n(?:[ \t]+.*\r?\n)*/m, '')
  writeFileSync(file, `${model.configYaml}\n${yaml}`)
}

const chunks = (): Promise<{ chunks_total: number; files_indexed: number; stale_count: number }> =>
  page.evaluate(async () => {
    const answer = await window.aecpilot.getIndexStatus()
    if (!answer.ok) throw new Error(answer.error)
    const { chunks_total, files_indexed, stale_count } = answer.status
    return { chunks_total, files_indexed, stale_count }
  })

const facts = (): Promise<string> =>
  page.evaluate(() => window.aecpilot.readMemoryFacts().then((answer) => JSON.stringify(answer)))

test.beforeAll(async () => {
  test.skip(!root || !phase, 'needs AEC_E2E_INSTALLED and AEC_E2E_UPDATE')
  if (!/^d:[\\/]aecpilot-cleantest[\\/]/i.test(root)) throw new Error(`not a test folder: ${root}`)
  model = await startStubModel(PORT)
})
test.afterAll(async () => {
  test.setTimeout(200_000)
  if (app) await stop()
  await model?.close()
})

test('AC21 before: a project with a chat, a schedule, an index and memory in the old version', async () => {
  test.skip(phase !== 'seed')
  test.setTimeout(45 * 60_000)
  mkdirSync(project, { recursive: true })
  mkdirSync(source, { recursive: true })
  writeFileSync(
    join(source, 'Нагрузки на щиты.md'),
    '# Нагрузки\n\nЩит ЩС-1 питает насосную станцию. Расчётная нагрузка — 42 кВт.\n'
  )

  // The first start makes the profile; the second one runs on the stub.
  await start()
  await stop()
  useStub()
  const models = join(profile, 'aec', 'embedding-models')
  if (cache && existsSync(join(cache, GGUF))) {
    mkdirSync(models, { recursive: true })
    copyFileSync(join(cache, GGUF), join(models, GGUF))
  }
  await start()

  const pick = async (dir: string): Promise<void> => {
    await app.evaluate(({ dialog }, target) => {
      dialog.showOpenDialog = (async () => ({ canceled: false, filePaths: [target] })) as never
    }, dir)
    expect(await page.evaluate(() => window.aecpilot.pickProjectDirectory())).toBe(dir)
  }
  await pick(project)
  expect(
    await page.evaluate((dir) => window.aecpilot.createProject(dir, 'Жилой дом 7', true), project)
  ).toMatchObject({ ok: true })
  await pick(source)
  expect(await page.evaluate((dir) => window.aecpilot.addSource(dir, true), source)).toMatchObject({
    ok: true
  })

  // The local model of the index and the memory, chosen as a person chooses it.
  await page.evaluate(() => {
    location.hash = '#/settings'
  })
  await page
    .getByTestId('settings-home')
    .getByRole('button', { name: /^Индекс и память/ })
    .click()
  const dialog = page.getByRole('dialog', { name: 'Индекс и память' })
  await dialog.locator('#data-rag').selectOption('local')
  await dialog.getByRole('button', { name: /^Скачать bge-m3/ }).click()
  await expect
    .poll(
      async () => {
        const status = await page.evaluate(() => window.aecpilot.getLocalEmbeddings())
        if (status.error) throw new Error(String(status.error))
        return !status.busy && status.model !== null
      },
      { timeout: 30 * 60_000, intervals: [5000], message: 'движок и модель на месте' }
    )
    .toBe(true)
  if (cache && !existsSync(join(cache, GGUF))) {
    mkdirSync(cache, { recursive: true })
    copyFileSync(join(models, GGUF), join(cache, GGUF))
  }
  // Text models of the graph and the memory: the stub's own address.
  const address = `http://127.0.0.1:${PORT}/v1`
  await dialog.locator('#data-extraction').selectOption('custom')
  await dialog.locator('#data-extraction-base-url').fill(address)
  await dialog.locator('#data-rag-extraction').fill('stub-model')
  await dialog.getByRole('checkbox', { name: /памят/i }).first().check()
  await dialog.locator('#data-memory').selectOption('custom')
  await dialog.locator('#data-memory-base-url').fill(address)
  await dialog.getByRole('checkbox', { name: /локальн/i }).check()
  await dialog.locator('#data-memory-llm').fill('stub-model')
  await page.screenshot({ path: join(beside, 'providers.png') })
  await dialog.getByRole('button', { name: /^Сохранить/ }).click()
  const confirm = dialog.getByRole('button', { name: 'Сохранить всё равно' })
  if (await confirm.isVisible().catch(() => false)) await confirm.click()
  await expect
    .poll(() => page.evaluate(() => window.aecpilot.getLocalEmbeddings().then((s) => s.running)), {
      timeout: 180_000,
      intervals: [2000],
      message: 'модель запущена'
    })
    .toBe(true)
  await page.evaluate(() => window.aecpilot.startIngest(true))
  await expect
    .poll(
      async () => {
        const state = await page.evaluate(() => window.aecpilot.getIngestState())
        if (!state.running && state.error) throw new Error(state.error)
        return !state.running && state.lastReport ? state.lastReport.files_failed : null
      },
      { timeout: 600_000, intervals: [2000], message: 'индексация закончилась' }
    )
    .toBe(0)

  // A key, a person's note, a task, a canvas and a schedule.
  const saved = await page.evaluate(
    async ({ note, title, canvas }) => ({
      key: await window.aecpilot.saveProviderKey({
        envVar: 'TAVILY_API_KEY',
        key: 'e2e-not-a-key'
      }),
      note: await window.aecpilot.writeMemoryNote('user', note),
      task: await window.aecpilot.tasksCreate({ title, start: '2026-12-28', due: '2026-12-30' }),
      canvas: await window.aecpilot.canvasCreate(canvas)
    }),
    { note: NOTE, title: TASK, canvas: CANVAS }
  )
  expect(saved).toMatchObject({ note: { ok: true }, task: { ok: true }, canvas: { ok: true } })
  // The saved key restarts the core.
  await page.waitForTimeout(5000)
  await expect
    .poll(
      () => page.evaluate(() => window.aecpilot.getGatewayState().then((s) => JSON.stringify(s))),
      {
        timeout: 200_000
      }
    )
    .toContain('ready')
  await stop()
  await start()
  await projectWindow()

  const job = await api<CronJob>('/api/cron/jobs', 'POST', {
    name: JOB,
    schedule: '0 17 * * 5',
    prompt: 'Собери сводку за неделю',
    deliver: 'local'
  })
  expect(job.id).toBeTruthy()

  // A chat of two turns: a document in a folder with a space and brackets, and a project fact.
  await openChats()
  await recordChatEvents(page)
  model.plan.push({
    name: 'write_file',
    arguments: { path: REPORT, content: '# Нагрузки\n\nЩС-1 — 42 кВт.\n' }
  })
  model.answers.push(`Готово: [Нагрузки](<${REPORT}>)`)
  expect((await turn(page, CHAT)).status).toBe('complete')
  model.plan.push({ name: 'mem0_add', arguments: { content: FACT } })
  model.answers.push('Запомнил.')
  expect((await turn(page, `Запомни: ${FACT}`)).status).toBe('complete')
  console.log(`AC21 results: ${JSON.stringify(model.results).slice(0, 600)}`)
  await expect.poll(facts, { timeout: 60_000 }).toContain('Петров')

  const seeded = { job: job.id, index: await chunks() }
  expect(seeded.index.chunks_total).toBeGreaterThan(0)
  writeFileSync(seededFile, JSON.stringify(seeded, null, 2))
  console.log(`AC21 seeded: ${JSON.stringify(seeded)}`)
  await page.screenshot({ path: join(beside, 'before.png') })
})

test('AC21 after: everything is still there in the new version', async () => {
  test.skip(phase !== 'check')
  test.setTimeout(20 * 60_000)
  const seeded = JSON.parse(readFileSync(seededFile, 'utf-8')) as {
    job: string
    index: { chunks_total: number }
  }
  await start()
  await projectWindow()
  const seen = await page.evaluate(async () => ({
    version: (await window.aecpilot.getVersion()).appVersion,
    project: await window.aecpilot.getCurrentProject(),
    recent: await window.aecpilot.listRecentProjects(),
    sources: await window.aecpilot.listSources(),
    keys: (await window.aecpilot.getProviderKeys(['TAVILY_API_KEY'])).keys,
    notes: await window.aecpilot.readMemoryNotes(),
    tasks: await window.aecpilot.tasksSnapshot(),
    canvases: await window.aecpilot.canvasList(),
    local: (await window.aecpilot.getLocalEmbeddings()).model
  }))
  console.log(`AC21 seen: ${JSON.stringify(seen).slice(0, 3000)}`)
  expect(seen.version).toBe(process.env.AEC_E2E_VERSION)
  expect(seen.project).toMatchObject({ name: 'Жилой дом 7', vaultPath: project })
  expect(JSON.stringify(seen.recent)).toContain('Жилой дом 7')
  expect(JSON.stringify(seen.sources)).toContain('Исходные данные')
  expect(seen.keys).toEqual([expect.objectContaining({ envVar: 'TAVILY_API_KEY', hasKey: true })])
  expect(JSON.stringify(seen.notes)).toContain(NOTE)
  expect(JSON.stringify(seen.tasks)).toContain(TASK)
  expect(JSON.stringify(seen.canvases)).toContain(CANVAS)
  expect(seen.local, 'локальная модель индекса').not.toBeNull()

  const job = (await api<CronJob[]>('/api/cron/jobs')).find((one) => one.id === seeded.job)
  expect(job).toMatchObject({ name: JOB, enabled: true })
  expect(JSON.stringify(job)).toContain('0 17 * * 5')
  expect(await chunks()).toMatchObject({
    chunks_total: seeded.index.chunks_total,
    stale_count: 0
  })
  await expect.poll(facts, { timeout: 120_000 }).toContain('Петров')

  // The old chat opens with its words, its document opens, and it goes on.
  await page.getByText(CHAT.slice(0, 20)).first().click()
  const message = page.locator('[data-slot="aui_assistant-message-root"]')
  await expect(message.first()).toContainText('Готово', { timeout: 60_000 })
  await page.screenshot({ path: join(beside, 'after.png') })
  await message.first().getByText('Нагрузки', { exact: true }).last().click()
  await expect(page.getByTestId('document-viewer')).toContainText('42 кВт', { timeout: 60_000 })

  await recordChatEvents(page)
  model.plan.push({
    name: 'mcp__aec_rag__rag_query',
    arguments: { query: 'расчётная нагрузка щита ЩС-1' }
  })
  model.answers.push('Нашёл.')
  expect((await turn(page, 'Найди нагрузку щита в документах')).status).toBe('complete')
  expect(model.results.at(-1), 'индекс отвечает').toContain('42 кВт')
  model.plan.push({ name: 'mem0_search', arguments: { query: 'кто ГИП проекта' } })
  model.answers.push('Нашёл в памяти.')
  expect((await turn(page, 'Кто ГИП?')).status).toBe('complete')
  // The tool answers in JSON with escaped Cyrillic.
  const recalled = JSON.parse(model.results.at(-1) ?? '{}') as { results?: { memory: string }[] }
  expect(
    recalled.results?.map((one) => one.memory),
    'память отвечает'
  ).toContain(FACT)
  await page.screenshot({ path: join(beside, 'after-turns.png') })
})
