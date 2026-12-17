// Task T131 (UR20, UR72; decision 0030) on the REAL core: a laptop works with an AECPilot server
// through one SSH login — no token, no second server program, no port visible from outside.
// The far machine's SSH server is `e2e/lib/ssh-server.ts`; `ssh`, both AECPilot processes, the
// core and its gateway are real. No provider key and no model calls: free.
// Task T132 (UR73) on the same stand: the server's agent works on the laptop. Its model is
// `e2e/lib/stub-model.ts`, which calls the tools the test names; all the rest is real.
// Installed programs: `AEC_E2E_EXECUTABLE` — the server's exe, `AEC_E2E_CLIENT_EXE` — the client's.
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'

import {
  _electron,
  expect,
  test,
  type ElectronApplication,
  type Locator,
  type Page
} from '@playwright/test'

import {
  desktopDir,
  hideFirstRunSurfaces,
  killProcessTree,
  launchStand,
  send,
  type Stand
} from '../lib/app'
import { prepareProfile, profileGateway, removeProfile, stopProfileGateway } from '../lib/core'
import { record } from '../lib/evidence'
import { startSshServer, type TestSshServer } from '../lib/ssh-server'
import { startStubModel, type StubModel } from '../lib/stub-model'

test.describe.configure({ mode: 'serial' })

const clientExe = process.env.AEC_E2E_CLIENT_EXE ?? ''

let far: TestSshServer
let model: StubModel
let serverProfile = ''
let gatewayPid = 0
let server: Stand
let client: ElectronApplication | undefined
let page: Page
let clientProfile = ''
let clientUserData = ''
let docs = ''
let clientOutput = ''
let clientPid: number | undefined

const serverLog = (): string => {
  const file = join(server.profileDir!, 'serve.log')
  return existsSync(file) ? readFileSync(file, 'utf-8') : ''
}
const gatewayUp = (from: number) =>
  expect
    .poll(() => serverLog().slice(from), { timeout: 240_000, intervals: [2000] })
    .toMatch(/gateway ensure: exit 0/)
const state = (): Promise<string> => page.evaluate(() => window.aecpilot.getGatewayState())
const powershell = (command: string): string =>
  execFileSync('powershell', ['-NoProfile', '-Command', command], { encoding: 'utf-8' }).trim()
const ticketCommands = (): number =>
  Number(
    powershell(
      "@(Get-CimInstance Win32_Process -Filter \"Name='python.exe'\" | Where-Object { $_.CommandLine -match 'gateway\\s+tickets' }).Count"
    )
  )

test.beforeAll(async () => {
  test.setTimeout(400_000)
  far = await startSshServer()
  docs = mkdtempSync(join(tmpdir(), 'aecpilot-e2e-docs-'))
  clientProfile = prepareProfile({ withoutProviderKey: true })
  clientUserData = mkdtempSync(join(tmpdir(), 'aecpilot-e2e-client-'))
  model = await startStubModel()
  serverProfile = prepareProfile({ withoutProviderKey: true })
  const config = join(serverProfile, 'config.yaml')
  writeFileSync(
    config,
    readFileSync(config, 'utf-8').replace(
      /^model:\r?\n(?:[ \t]+.*\r?\n)+/m,
      `${model.configYaml}\n`
    )
  )
  server = await launchStand({
    mode: 'live',
    label: 'live-t131-server',
    besideAnother: true,
    withoutProviderKey: true,
    args: ['--server'],
    profileDir: serverProfile,
    env: { AEC_SERVER_DOOR_HOME: far.home }
  })
})

test.afterAll(async () => {
  test.setTimeout(200_000)
  // First of all: a client that ended by itself leaves nothing else to learn from.
  mkdirSync(join(desktopDir, 'test-results'), { recursive: true })
  writeFileSync(join(desktopDir, 'test-results', 'live-t131-client-output.log'), clientOutput)
  await client?.close().catch(() => undefined)
  killProcessTree(clientPid)
  if (clientProfile) {
    stopProfileGateway(clientProfile)
    removeProfile(clientProfile)
  }
  await server?.close()
  if (serverProfile) {
    stopProfileGateway(serverProfile)
    removeProfile(serverProfile)
  }
  await model?.close()
  await far?.close()
  for (const dir of [clientUserData, docs]) {
    if (dir) rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 1000 })
  }
})

test('T131.1 сервер: шлюз только на этой машине, дверь без секретов', async () => {
  test.setTimeout(300_000)
  await gatewayUp(0)
  const answer = profileGateway(server.profileDir!)
  expect(answer.state).toBe('ready')
  const origin = new URL(answer.endpoint!.api_origin)
  expect(origin.hostname).toBe('127.0.0.1')

  gatewayPid = Number(
    powershell(
      `(Get-NetTCPConnection -State Listen -LocalPort ${origin.port} | Select-Object -First 1).OwningProcess`
    )
  )
  expect(gatewayPid).toBeGreaterThan(0)

  const door = readFileSync(join(far.home, '.aecpilot', 'core.cmd'), 'utf-8')
  expect(door).toContain('HERMES_HOME')
  expect(door).not.toMatch(/TOKEN|API_KEY|SECRET/i)
  expect(existsSync(join(server.userDataDir, 'server-token.json'))).toBe(false)
})

test('T131.2 ноутбук: проверка и подключение по SSH, ничего кроме адреса не вводится', async () => {
  test.setTimeout(400_000)
  const env: Record<string, string> = {
    ...(process.env as Record<string, string>),
    // T132: a command run by the laptop sees the laptop's environment.
    E2E_SIDE: 'laptop',
    AEC_HERMES_HOME: clientProfile,
    AEC_SSH_CONFIG: far.configFile
  }
  for (const key of ['AEC_GATEWAY_URL', 'AEC_GATEWAY_REST_URL', 'AEC_E2E_HOOKS']) delete env[key]
  client = await _electron.launch({
    ...(clientExe ? { executablePath: clientExe, cwd: dirname(clientExe) } : { cwd: desktopDir }),
    args: [...(clientExe ? [] : ['.']), `--user-data-dir=${clientUserData}`],
    env
  })
  client.process().stdout?.on('data', (chunk: Buffer) => (clientOutput += chunk.toString()))
  client.process().stderr?.on('data', (chunk: Buffer) => (clientOutput += chunk.toString()))
  clientPid = client.process().pid
  client.process().once('exit', (code, signal) => {
    clientOutput += `\n[test] ${new Date().toISOString()} the client ended: ${code} ${signal}\n`
  })
  const first = await client.firstWindow({ timeout: 240_000 })
  page =
    client
      .windows()
      .find(
        (candidate) => candidate.url().startsWith('file://') && !candidate.url().includes('win=')
      ) ?? first
  await client.evaluate(({ BrowserWindow }) => {
    BrowserWindow.getAllWindows()[0]?.setBounds({ x: 0, y: 0, width: 1500, height: 1000 })
  })
  await page.waitForFunction(
    () => (window as unknown as { hermesDesktop?: unknown }).hermesDesktop !== undefined,
    undefined,
    { timeout: 60_000 }
  )
  await hideFirstRunSurfaces(page)

  for (const shell of ['powershell', 'cmd'] as const) {
    far.shell = shell
    const checked = await page.evaluate(
      (sshHost) => window.aecpilot.testConnection({ mode: 'ssh', sshHost }),
      far.host
    )
    console.log(`T131.2 проверка (${shell}): ${JSON.stringify(checked)}`)
    expect(checked).toMatchObject({ ok: true })
  }
  expect(far.commands.join('\n'), 'проверка ничего не запускает').not.toContain('--start')

  const applied = await page.evaluate(
    (sshHost) => window.aecpilot.applyConnection({ mode: 'ssh', sshHost }),
    far.host
  )
  expect(applied, JSON.stringify(applied)).toMatchObject({ ok: true })
  await expect.poll(state, { timeout: 120_000, intervals: [1000] }).toBe('ready')
  expect(far.running(), 'одна сессия: и туннель, и билеты').toBe(1)
})

/** The chat is ready to write in. «AECPilot выглядит по-новому» comes over it once, whenever the
 *  list of earlier chats has loaded; the person closes it with «За работу». */
async function chatField(): Promise<void> {
  const field = page.getByRole('textbox', { name: /Сообщение/ })
  const toWork = page.getByRole('button', { name: 'За работу' })
  await expect(field.or(toWork).first()).toBeVisible({ timeout: 120_000 })
  if (await toWork.isVisible()) await toWork.click()
  await expect(field).toBeVisible({ timeout: 30_000 })
}

test('T131.3 проект открывается на диске сервера, чаты и регулярные задачи — сервера', async () => {
  test.setTimeout(300_000)
  const projectDir = join(docs, 'Проект на сервере')
  mkdirSync(projectDir)
  const created = await page.evaluate(
    (dir) => window.aecpilot.createProject(dir, 'T131', true),
    projectDir
  )
  expect(created, JSON.stringify(created)).toMatchObject({ ok: true })
  const told = JSON.parse(
    readFileSync(join(projectDir, '.aecpilot', 'server-state.json'), 'utf8')
  ) as { project: string }
  expect(told.project.toLowerCase()).toBe(projectDir.toLowerCase())
  await chatField()

  const desktop = (path: string): Promise<unknown> =>
    page.evaluate(
      (restPath) =>
        (
          window as unknown as {
            hermesDesktop: { api(request: { path: string }): Promise<unknown> }
          }
        ).hermesDesktop.api({ path: restPath }),
      path
    )
  const sidebar = (await desktop('/api/profiles/sessions/sidebar?recents_profile=all')) as {
    recents: { failed?: boolean; sessions?: unknown[] }
  }
  expect(sidebar.recents.failed, JSON.stringify(sidebar).slice(0, 400)).toBeFalsy()
  expect(Array.isArray(await desktop('/api/cron/jobs?profile=all'))).toBe(true)
  await record(test.info(), page)

  // A key typed on the laptop would not reach the server's core: refused, not «saved».
  const refused = await page.evaluate(() =>
    window.aecpilot.saveProviderKey({ envVar: 'OPENAI_API_KEY', key: 'sk-e2e-not-a-key' })
  )
  expect(refused).toMatchObject({ ok: false })
  expect(refused.error).toContain('на другой машине')
  expect(await state(), 'подключение осталось к серверу').toBe('ready')
})

test('T131.4 пропала сеть — подключается заново само', async () => {
  test.setTimeout(300_000)
  const before = far.commands.length
  far.dropAll()
  await expect.poll(() => far.commands.length, { timeout: 120_000 }).toBeGreaterThan(before)
  await expect.poll(state, { timeout: 120_000, intervals: [1000] }).toBe('ready')
  await expect.poll(() => far.running(), { timeout: 60_000 }).toBe(1)
})

const modeSelect = (): Locator => page.locator('[data-slot="user-device-mode"]')
const consent = (): Locator => page.locator('[data-slot="device-consent-card"]')

async function openGatewaySettings(): Promise<void> {
  await page.evaluate(() => {
    location.hash = '#/settings?tab=gateway'
  })
  await expect(modeSelect()).toBeVisible({ timeout: 60_000 })
  await modeSelect().scrollIntoViewIfNeeded()
}

async function setMode(name: RegExp): Promise<void> {
  await openGatewaySettings()
  await modeSelect().click()
  await page.getByRole('option', { name }).click()
  await expect(modeSelect()).toHaveText(name)
}

/** The agent on the server is asked for one command on the laptop. */
async function askForCommand(command: string): Promise<void> {
  await page.evaluate(() => {
    location.hash = '#/'
  })
  await chatField()
  model.plan = [{ name: 'terminal', arguments: { command, device: 'user' } }]
  await send(page, 'Выполни команду на моём компьютере.')
}
const answers = (count: number) =>
  expect.poll(() => model.results.length, { timeout: 120_000 }).toBe(count)
const bashPath = (path: string): string => path.replace(/\\/g, '/')

test('T132.1 настройка: по умолчанию выключена, агент второго компьютера не видит', async () => {
  test.setTimeout(300_000)
  await openGatewaySettings()
  await expect(modeSelect()).toHaveText('Выкл.')
  await expect(
    page.getByText(/По умолчанию выключено, у каждого агента своя настройка/)
  ).toBeVisible()
  await record(test.info(), page)

  await askForCommand('echo no > never.txt')
  await answers(1)
  expect(model.offered('terminal'), 'инструмент есть').toContain('command')
  expect(model.offered('terminal'), 'о втором компьютере не сказано').not.toContain('device')
  await expect(consent()).toHaveCount(0)
})

test('T132.2 «Всегда»: команда сервера выполнена на ноутбуке без вопроса', async () => {
  test.setTimeout(300_000)
  await setMode(/Всегда разрешать/)
  const file = join(docs, 'с сервера.txt')
  await askForCommand(
    `echo "side=$E2E_SIDE key=$AEC_HERMES_HOME" > "${bashPath(file)}" && echo done`
  )
  await answers(2)
  expect(model.offered('terminal')).toContain('device')
  expect(model.results.at(-1)).toContain('done')
  expect(readFileSync(file, 'utf-8').trim(), 'среда ноутбука без наших настроек').toBe(
    'side=laptop key='
  )
  await expect(consent()).toHaveCount(0)
  await record(test.info(), page)
})

test('T132.3 папка-источник: и при «Всегда» спрашивает, запрет ничего не меняет', async () => {
  test.setTimeout(400_000)
  const source = join(docs, 'Чертежи')
  mkdirSync(source)
  const added = await page.evaluate((dir) => window.aecpilot.addSource(dir, true), source)
  expect(added, JSON.stringify(added)).toMatchObject({ ok: true })
  const file = join(source, 'правка.txt')
  const command = `echo changed > "${bashPath(file)}"`

  // The list of sources is re-read every few seconds.
  await page.waitForTimeout(4000)
  await askForCommand(command)
  await expect(consent()).toBeVisible({ timeout: 120_000 })
  await expect(consent()).toContainText('Чертежи')
  await record(test.info(), page)
  expect(existsSync(file), 'до ответа ничего не выполнено').toBe(false)
  await consent().getByRole('button', { name: 'Запретить' }).click()
  await answers(3)
  expect(existsSync(file)).toBe(false)

  await askForCommand(command)
  await expect(consent()).toBeVisible({ timeout: 120_000 })
  await consent().getByRole('button', { name: 'Разрешить один раз' }).click()
  await answers(4)
  expect(readFileSync(file, 'utf-8').trim()).toBe('changed')
})

test('T132.4 «Спрашивать» и «Выкл.»', async () => {
  test.setTimeout(400_000)
  await setMode(/Спрашивать каждый раз/)
  const file = join(docs, 'спросил.txt')
  await askForCommand(`echo asked > "${bashPath(file)}"`)
  await expect(consent()).toBeVisible({ timeout: 120_000 })
  expect(existsSync(file)).toBe(false)
  await consent().getByRole('button', { name: 'Разрешить один раз' }).click()
  await answers(5)
  expect(readFileSync(file, 'utf-8').trim()).toBe('asked')

  await setMode(/Выкл/)
  const refused = join(docs, 'запрещено.txt')
  await askForCommand(`echo off > "${bashPath(refused)}"`)
  await answers(6)
  expect(existsSync(refused)).toBe(false)
  await expect(consent()).toHaveCount(0)
})

test('T131.5 сервер остановлен — клиент говорит об этом словами и возвращается сам', async () => {
  test.setTimeout(500_000)
  const composer = page.getByRole('textbox', { name: /Message|Сообщение/ })
  const exited = new Promise((resolve) => server.app.process().once('exit', resolve))
  await server.app.close()
  await exited
  expect(serverLog(), 'сервер останавливает свой шлюз').toMatch(/gateway stop: exit 0/)
  await expect
    .poll(() => powershell(`[bool](Get-Process -Id ${gatewayPid} -ErrorAction SilentlyContinue)`), {
      timeout: 60_000
    })
    .toBe('False')
  await expect.poll(state, { timeout: 120_000, intervals: [1000] }).not.toBe('ready')
  await expect(composer).toHaveAttribute('data-placeholder', /Переподключение|Reconnecting/, {
    timeout: 60_000
  })
  const checked = (await page.evaluate(
    (sshHost) => window.aecpilot.testConnection({ mode: 'ssh', sshHost }),
    far.host
  )) as { ok: boolean; error?: string }
  console.log(`T131.5 проверка: ${JSON.stringify(checked)}`)
  expect(checked.ok).toBe(false)
  expect(checked.error).toContain('не запущен')
  await record(test.info(), page)

  const from = serverLog().length
  await server.relaunch()
  await gatewayUp(from)
  await expect.poll(state, { timeout: 240_000, intervals: [2000] }).toBe('ready')
  await expect(composer).not.toHaveAttribute('data-placeholder', /Переподключение|Reconnecting/, {
    timeout: 60_000
  })
})

test('T131.6 ноутбук закрыт — на сервере ничего не осталось, а он работает', async () => {
  test.setTimeout(200_000)
  expect(ticketCommands()).toBeGreaterThan(0)
  await client!.close()
  client = undefined
  await expect.poll(() => far.running(), { timeout: 60_000 }).toBe(0)
  await expect.poll(ticketCommands, { timeout: 60_000, intervals: [2000] }).toBe(0)
  expect(profileGateway(server.profileDir!).state).toBe('ready')
})
