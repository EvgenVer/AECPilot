// Подключение к ядру через ssh — сторона процессов (задачи 3.12 и T131, SPEC UR20, решение 0030).
//
// Решения без побочных действий — в `ssh-pure.ts` и `ssh-gateway-pure.ts`; здесь запуск `ssh`,
// ожидание и остановка. Всё внешнее вносится снаружи (`SshDeps`), поэтому проверить можно и то,
// что обычно проверяют только руками: что после отказа за нами не остался процесс.
//
// ТРИ ЗАХОДА НА ТУ МАШИНУ. Какая там оболочка → где работающий шлюз (`gateway attach`) → одна
// сессия, которая держит и проброс порта шлюза, и выдачу билетов (`gateway tickets --serve`).
// Третья живёт, пока живо подключение: туннеля без билетов и билетов без туннеля не бывает.
//
// ШЛЮЗ НЕ НАШ. Отключение закрывает сессию и только её: шлюз той машины и все ходы на нём
// работают дальше. Постоянного токена нет; билет живёт секунды и нигде не хранится.

import { spawn, type ChildProcess } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { createServer } from 'node:net'
import { homedir } from 'node:os'
import { join } from 'node:path'

import type { GatewayEndpoint, GatewayTicketPurpose } from './local-gateway'
import {
  ATTACH_SECONDS,
  attachCommand,
  parseAttachAnswer,
  parseShellProbe,
  readTicketsHello,
  remoteAddress,
  SHELL_PROBE,
  ticketsCommand,
  type AttachAnswer,
  type RemoteShell
} from './ssh-gateway-pure'
import {
  classifySshError,
  loopbackPortOf,
  parseSshConfig,
  resolveSshHost,
  sshArgs,
  sshExecArgs,
  sshForwardArgs,
  sshErrorMessage,
  withLocalPort,
  type SshError,
  type SshHostEntry,
  type SshTarget
} from './ssh-pure'
import { mainT } from './i18n'

/** Один короткий заход (какая оболочка). */
const PROBE_TIMEOUT_MS = 20_000
/** `gateway attach`: его собственный срок плюс вход по ssh и запуск Python. */
const ATTACH_TIMEOUT_MS = (ATTACH_SECONDS + 15) * 1000
/** Первая строка `tickets --serve`: вход по ssh и импорт ядра. */
const HELLO_TIMEOUT_MS = 45_000
const TICKET_TIMEOUT_MS = 15_000
const POLL_MS = 100

export interface SshDeps {
  spawnSsh: (args: string[]) => ChildProcess
  /** Отвечает ли адрес предпросмотра через проброс. Любой ответ — успех. */
  probe: (url: string) => Promise<boolean>
  freePort: () => Promise<number>
  wait: (ms: number) => Promise<void>
  now: () => number
}

/** How much of ssh's stderr is kept (M10). */
export const SSH_STDERR_KEEP = 4096
/** How much of one command's output is read: the answers are a few hundred bytes. */
const STDOUT_KEEP = 65_536

const defaultDeps: SshDeps = {
  spawnSsh: (args) => {
    // The e2e run's own ssh settings instead of the person's `~/.ssh/config` and known_hosts.
    const config = process.env.AEC_SSH_CONFIG
    return spawn('ssh', config ? ['-F', config, ...args] : args, {
      stdio: ['pipe', 'pipe', 'pipe'],
      windowsHide: true
    })
  },
  probe: async (url) => {
    try {
      await fetch(url, { signal: AbortSignal.timeout(3000) })
      return true
    } catch {
      return false
    }
  },
  freePort: () =>
    new Promise((resolve, reject) => {
      const server = createServer()
      server.on('error', reject)
      server.listen(0, '127.0.0.1', () => {
        const address = server.address()
        const port = typeof address === 'object' && address ? address.port : 0
        server.close(() =>
          port === 0 ? reject(new Error(mainT('ssh.noFreePort'))) : resolve(port)
        )
      })
    }),
  wait: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
  now: () => Date.now()
}

let deps: SshDeps = defaultDeps

/** Для тестов: подменяет всё внешнее. */
export function configureSsh(value: Partial<SshDeps>): void {
  deps = { ...defaultDeps, ...value }
}

/** Живое подключение к шлюзу той машины. */
export interface SshLink {
  /** Шлюз той машины; `api_origin` — уже наш конец туннеля. */
  endpoint: GatewayEndpoint
  /** Одноразовый билет; `profile` — имя профиля, для которого он нужен. */
  mint: (purpose: GatewayTicketPurpose, profile: string | null) => Promise<string>
  alive: () => boolean
}

interface ActiveLink {
  proc: ChildProcess
  link: SshLink
  /** Куда подключились. Нужна, чтобы к живой сессии можно было добавить
   * проброс порта под предпросмотр (задача 3E.5). */
  target: SshTarget
}

let active: ActiveLink | undefined

/** The process of a connection still being made. Full review 2026-12-02 (L3): only `active`
 *  was known, so a second start or a stop in that window did not see the first process. */
let pending: ChildProcess | undefined

/** Пробросы под предпросмотр: порт НА ТОЙ стороне → наш процесс и наш порт.
 * Ключ по удалённому порту, потому что переспрашивают именно про него.
 */
const forwards = new Map<number, { proc: ChildProcess; localPort: number }>()

/** Сколько ждём, пока проброс начнёт отвечать. Коротко нарочно: панель уже
 * открыта, и каждая секунда здесь — секунда пустоты перед человеком. */
const FORWARD_TIMEOUT_MS = 3_000
const FORWARD_INTERVAL_MS = 200

/** Имена хостов из `~/.ssh/config` — те, что человек уже настроил сам. Файла
 * нет или он нечитаем — пустой список: это не ошибка, а «предложить нечего». */
export function sshConfigHosts(): { hosts: string[] } {
  return { hosts: readSshConfig().map((entry) => entry.alias) }
}

export function sshResolveHost(alias: unknown): {
  hostname: string | null
  identityFile: string | null
  port: number | null
  user: string | null
} {
  const entry = resolveSshHost(readSshConfig(), alias)
  if (!entry) return { hostname: null, identityFile: null, port: null, user: null }

  return {
    hostname: entry.hostName === '' ? null : entry.hostName,
    identityFile: entry.identityFile === '' ? null : entry.identityFile,
    port: entry.port,
    user: entry.user === '' ? null : entry.user
  }
}

function readSshConfig(): SshHostEntry[] {
  // Читается ТОЛЬКО config. Приватные ключи этот код не открывает никогда —
  // ни здесь, ни где-либо ещё: `IdentityFile` для нас путь, а не содержимое.
  const path = join(homedir(), '.ssh', 'config')
  try {
    return existsSync(path) ? parseSshConfig(readFileSync(path, 'utf-8')) : []
  } catch {
    return []
  }
}

/** Отказ подключения. `sshError` — код из их словаря: их экран настроек по нему показывает свой
 *  текст с нужным действием. */
export class SshConnectError extends Error {
  readonly sshError: SshError

  constructor(sshError: SshError, message = sshErrorMessage(sshError)) {
    super(message)
    this.name = 'SshConnectError'
    this.sshError = sshError
  }
}

interface ExecResult {
  code: number | null
  stdout: string
  stderr: string
}

/** Одна команда на той машине, до конца. `owner` — её можно остановить вместе с подключением. */
async function exec(args: string[], timeoutMs: number, owner: boolean): Promise<ExecResult> {
  const proc = deps.spawnSsh(args)
  if (owner) pending = proc
  let stdout = ''
  let stderr = ''
  let done = false
  let code: number | null = null

  proc.stdout?.on('data', (chunk: Buffer) => {
    stdout = (stdout + chunk.toString('utf-8')).slice(-STDOUT_KEEP)
  })
  proc.stderr?.on('data', (chunk: Buffer) => {
    stderr = (stderr + chunk.toString('utf-8')).slice(-SSH_STDERR_KEEP)
  })
  // `close`, а не `exit`: вывод к этому моменту дочитан.
  proc.on('close', (exitCode: number | null) => {
    code = exitCode
    done = true
  })
  // Без обработчика ошибка запуска (нет `ssh` в PATH) свалила бы весь процесс.
  proc.on('error', (error: Error) => {
    stderr += `\n${error.message}`
    done = true
  })
  proc.stdin?.on('error', () => undefined)
  proc.stdin?.end()

  const deadline = deps.now() + timeoutMs
  while (!done && deps.now() < deadline) {
    if (owner && pending !== proc) {
      await killTunnel(proc)
      throw new SshConnectError('unknown', mainT('ssh.superseded'))
    }
    await deps.wait(POLL_MS)
  }
  if (owner && pending === proc) pending = undefined
  if (!done) {
    await killTunnel(proc)
    throw new SshConnectError('timeout')
  }
  return { code, stdout, stderr }
}

async function remoteShell(target: SshTarget, owner: boolean): Promise<RemoteShell> {
  const result = await exec(sshExecArgs(target, SHELL_PROBE), PROBE_TIMEOUT_MS, owner)
  const shell = parseShellProbe(result.stdout)
  if (shell) return shell
  // 255 — код самого ssh: не пустили, не достучались. Иной код — на той стороне оболочка,
  // которой не знаем.
  throw new SshConnectError(
    result.code === 0 ? 'unsupported-platform' : classifySshError(result.stderr)
  )
}

/** Почему не подключились, если `gateway attach` ответил не «готов». */
function attachFailure(answer: AttachAnswer, result: ExecResult): SshConnectError {
  if (answer.kind === 'absent') {
    return new SshConnectError(
      'unknown',
      mainT(answer.core.kind === 'server' ? 'ssh.serverNotRunning' : 'ssh.gatewayNotRunning')
    )
  }
  if (answer.kind === 'refused') {
    return new SshConnectError('unknown', mainT('ssh.gatewayRefused', answer.message))
  }
  if (result.code === 255) return new SshConnectError(classifySshError(result.stderr))
  // Их CLI на незнакомую команду выходит с кодом 2 — ядро есть, но старше 1.0. Всё остальное
  // без ответа — команды `hermes` там нет.
  return new SshConnectError(result.code === 2 ? 'update-required' : 'hermes-not-found')
}

/**
 * Находит шлюз той машины, пробрасывает его порт сюда и открывает выдачу билетов.
 * Бросает `SshConnectError`; отказ — это состояние, которое человеку показывают словами.
 */
export async function openSshLink(target: SshTarget): Promise<SshLink> {
  // Review of the L3 fix: a stop (or another start, which stops first) between two steps moves
  // the generation on, and this start gives up instead of spawning the next one. Taken before the
  // first wait: a stop during it counts too.
  const stopped = stopSshTunnel()
  const generation = tunnelGeneration
  await stopped
  const assertCurrent = (): void => {
    if (generation !== tunnelGeneration) {
      throw new SshConnectError('unknown', mainT('ssh.superseded'))
    }
  }

  assertCurrent()
  const shell = await remoteShell(target, true)
  assertCurrent()
  const found = await exec(
    sshExecArgs(target, attachCommand(shell, target)),
    ATTACH_TIMEOUT_MS,
    true
  )
  assertCurrent()
  const answer = parseAttachAnswer(found.stdout)
  if (answer.kind !== 'ready') throw attachFailure(answer, found)

  let localPort: number
  try {
    localPort = await deps.freePort()
  } catch (error: unknown) {
    throw new SshConnectError('unknown', describe(error))
  }
  assertCurrent()

  const proc = deps.spawnSsh(
    sshArgs(
      target,
      localPort,
      remoteAddress(answer.endpoint),
      ticketsCommand(shell, target, answer.core)
    )
  )
  pending = proc
  const channel = new TicketChannel(proc)
  let hello: string
  try {
    hello = await channel.hello()
  } catch (error: unknown) {
    const superseded = pending !== proc
    if (!superseded) pending = undefined
    await killTunnel(proc)
    if (superseded) throw new SshConnectError('unknown', mainT('ssh.superseded'))
    console.warn('aecpilot: ssh ticket channel FAIL', describe(error))
    throw new SshConnectError(
      channel.exitCode === 255 ? classifySshError(channel.stderr) : 'timeout',
      channel.exitCode === 255 ? undefined : mainT('ssh.coreNoAnswer')
    )
  }
  if (pending !== proc) {
    await killTunnel(proc)
    throw new SshConnectError('unknown', mainT('ssh.superseded'))
  }
  pending = undefined

  const verdict = readTicketsHello(hello, answer.endpoint)
  if (!verdict.ok) {
    await killTunnel(proc)
    throw new SshConnectError('unknown', mainT('ssh.gatewayRefused', verdict.error))
  }

  const link: SshLink = {
    endpoint: { ...answer.endpoint, api_origin: `http://127.0.0.1:${localPort}` },
    mint: (purpose, profile) => channel.mint(purpose, profile),
    alive: () => !channel.closed
  }
  active = { proc, link, target }
  // Сессия может умереть и потом — тогда цель обязана исчезнуть, иначе
  // запросы уйдут в закрытый порт и будут выглядеть как «ядро молчит».
  channel.onClose(() => {
    if (active?.proc !== proc) return
    active = undefined
    // Пробросы шли к той же машине: без подключения они ведут в никуда.
    void stopForwards()
  })
  return link
}

interface PendingTicket {
  resolve: (ticket: string) => void
  reject: (error: Error) => void
  timer: ReturnType<typeof setTimeout>
}

/** One `gateway tickets --serve`: a hello line, then one reply line per request line. Every error
 *  starts with «Gateway ticket»: `core-gateway.ts` reads that as «that gateway is gone» and
 *  connects again. */
class TicketChannel {
  closed = false
  exitCode: number | null = null
  stderr = ''
  private output = ''
  private sequence = 0
  private helloLine: string | undefined
  private waiting = new Map<number, PendingTicket>()
  private closeListeners: Array<() => void> = []

  constructor(private proc: ChildProcess) {
    proc.stdout?.on('data', (chunk: Buffer) => this.receive(chunk.toString('utf-8')))
    // stderr копится: разбирать его нужно ПОСЛЕ отказа. Full review 2026-12-02 (M10): only
    // its tail is kept — the session lives as long as the window.
    proc.stderr?.on('data', (chunk: Buffer) => {
      this.stderr = (this.stderr + chunk.toString('utf-8')).slice(-SSH_STDERR_KEEP)
    })
    proc.on('exit', (code: number | null) => {
      this.exitCode = code
      this.shut()
    })
    proc.on('error', (error: Error) => {
      this.stderr += `\n${error.message}`
      this.exitCode ??= 255
      this.shut()
    })
    proc.stdin?.on('error', () => this.shut())
  }

  async hello(): Promise<string> {
    const deadline = deps.now() + HELLO_TIMEOUT_MS
    while (this.helloLine === undefined) {
      if (this.closed) throw new Error('Gateway ticket channel closed before its hello')
      if (deps.now() >= deadline) throw new Error('Gateway ticket channel gave no hello')
      await deps.wait(POLL_MS)
      if (pending !== this.proc) throw new Error('Gateway ticket channel superseded')
    }
    return this.helloLine
  }

  mint(purpose: GatewayTicketPurpose, profile: string | null): Promise<string> {
    return new Promise((resolve, reject) => {
      if (this.closed) {
        reject(new Error('Gateway ticket channel is closed'))
        return
      }
      const id = ++this.sequence
      const timer = setTimeout(() => {
        this.waiting.delete(id)
        reject(new Error('Gateway ticket channel did not answer'))
        // A channel that stopped answering is of no use: the next request opens a new one.
        this.proc.kill()
        this.shut()
      }, TICKET_TIMEOUT_MS)
      this.waiting.set(id, { resolve, reject, timer })
      // Their command refuses a profile on an interactive ticket: that one serves every profile.
      const body = {
        id,
        purpose,
        ...(profile !== null && purpose !== 'interactive' ? { profile } : {})
      }
      this.proc.stdin?.write(`${JSON.stringify(body)}\n`)
    })
  }

  onClose(listener: () => void): void {
    if (this.closed) listener()
    else this.closeListeners.push(listener)
  }

  private receive(text: string): void {
    this.output += text
    let end: number
    while ((end = this.output.indexOf('\n')) >= 0) {
      const line = this.output.slice(0, end).trim()
      this.output = this.output.slice(end + 1)
      // A login banner or a profile script may print before the command does.
      if (!line.startsWith('{')) continue
      if (this.helloLine === undefined) this.helloLine = line
      else this.settle(line)
    }
    if (this.output.length > STDOUT_KEEP) this.output = ''
  }

  private settle(line: string): void {
    let reply: { id?: unknown; ok?: unknown; ticket?: unknown; error?: Record<string, unknown> }
    try {
      reply = JSON.parse(line) as typeof reply
    } catch {
      return
    }
    const waiter = this.waiting.get(reply.id as number)
    if (!waiter) return
    this.waiting.delete(reply.id as number)
    clearTimeout(waiter.timer)
    if (reply.ok === true && typeof reply.ticket === 'string' && reply.ticket) {
      waiter.resolve(reply.ticket)
      return
    }
    const code = String(reply.error?.code ?? '')
    const message = String(reply.error?.message ?? 'the gateway refused the ticket')
    // A profile that gateway does not serve is an answer about the profile, not a lost gateway.
    const aboutProfile = ['unknown_profile', 'profile_not_served', 'invalid_request'].includes(code)
    waiter.reject(new Error(aboutProfile ? message : `Gateway ticket refused: ${message}`))
  }

  private shut(): void {
    if (this.closed) return
    this.closed = true
    for (const waiter of this.waiting.values()) {
      clearTimeout(waiter.timer)
      waiter.reject(new Error('Gateway ticket channel closed'))
    }
    this.waiting.clear()
    for (const listener of this.closeListeners.splice(0)) listener()
  }
}

/**
 * Адрес, который откроется ЗДЕСЬ (задача 3E.5, UR31, риск R13).
 *
 * ЧТО ЛОМАЕТСЯ БЕЗ ЭТОГО. При удалённом ядре агент поднимает свой сервер на
 * ТОЙ машине и отвечает `http://localhost:5173`. Слово `localhost` в этом
 * ответе означает петлю той машины — а панель предпросмотра живёт здесь, и
 * здесь на этом порту либо ничего, либо чужое. Второе хуже первого: человек
 * увидел бы не пустоту, а чужую страницу, и поверил бы ей.
 *
 * ЧЕСТНЫЙ ОТКАЗ ВМЕСТО ТИШИНЫ. Ответ ВСЕГДА адрес. Нет туннеля, адрес не
 * петлевой, проброс не поднялся — возвращается исходный, и человек видит
 * обычную ошибку загрузки с адресом, который действительно не открылся. Это
 * прямо то, чего требует R13: поверхность либо работает удалённо, либо
 * отказывает объяснимо; молчаливая неработа — дефект.
 *
 * ПРОБРОС ПЕРЕЖИВАЕТ ВЫЗОВ, НО НЕ СЕССИЮ. Один порт — один процесс `ssh -N`,
 * запомненный по НОМЕРУ ПОРТА НА ТОЙ СТОРОНЕ: перезаход на ту же страницу
 * переиспользует его, а не плодит сессии. Все они закрываются вместе с
 * туннелем — порт, ведущий в никуда, опаснее отсутствующего.
 */
export async function reachablePreviewUrl(url: string): Promise<string> {
  const tunnel = active
  if (!tunnel) return url

  const remotePort = loopbackPortOf(url)
  if (remotePort === null) return url

  const known = forwards.get(remotePort)
  if (known) return withLocalPort(url, known.localPort)

  let localPort: number
  try {
    localPort = await deps.freePort()
  } catch {
    return url
  }

  const proc = deps.spawnSsh(sshForwardArgs(tunnel.target, localPort, remotePort))
  let failed = false
  proc.on('exit', () => {
    failed = true
    if (forwards.get(remotePort)?.proc === proc) forwards.delete(remotePort)
  })
  proc.on('error', () => {
    failed = true
    forwards.delete(remotePort)
  })
  forwards.set(remotePort, { proc, localPort })

  // Проброс поднимается не мгновенно, а страница загрузится сразу же. Ждём
  // короткое время: дольше — и человек смотрит в пустую панель, объясняя себе
  // это тем, что «оно думает».
  const deadline = deps.now() + FORWARD_TIMEOUT_MS
  while (deps.now() < deadline) {
    if (failed) return url
    if (await deps.probe(`http://127.0.0.1:${localPort}/`)) return withLocalPort(url, localPort)
    await deps.wait(FORWARD_INTERVAL_MS)
  }

  // Не ответил — но процесс жив и порт, возможно, поднимется. Возвращаем наш
  // адрес: сервер на той стороне мог просто ещё не встать, а проброс уже есть.
  return failed ? url : withLocalPort(url, localPort)
}

async function stopForwards(): Promise<void> {
  const open = [...forwards.values()]
  forwards.clear()
  await Promise.all(open.map(({ proc }) => killTunnel(proc)))
}

/** Moves on with every stop: a start that began before it does not spawn after it. */
let tunnelGeneration = 0

export async function stopSshTunnel(): Promise<void> {
  tunnelGeneration += 1
  await stopForwards()
  const waiting = pending
  pending = undefined
  if (waiting) await killTunnel(waiting)
  if (!active) return
  const { proc } = active
  active = undefined
  await killTunnel(proc)
}

async function killTunnel(proc: ChildProcess): Promise<void> {
  if (proc.exitCode !== null || proc.signalCode !== null) return

  proc.kill()
  // Дать сессии закрыться самой: тогда и выдача билетов на той стороне кончается сразу, а
  // не по обрыву связи. Ядро там работает дальше — им владеет программа сервера.
  await deps.wait(300)
  if (proc.exitCode === null && proc.signalCode === null) proc.kill('SIGKILL')
}

function describe(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

export interface SshProbeResult {
  ok: boolean
  host: string
  remoteHermesPath?: string
  remoteHermesVersion?: string
  remotePlatform?: string
  sshError?: SshError
  error?: string
}

/**
 * «Проверить подключение» — ничего там не запуская.
 *
 * Отвечает на вопросы, которые человек задаёт ДО подключения: пустит ли сервер, есть ли там
 * ядро, какое и работает ли. Живому подключению эта проверка не мешает.
 */
export async function probeSsh(target: SshTarget): Promise<SshProbeResult> {
  try {
    const shell = await remoteShell(target, false)
    const result = await exec(
      sshExecArgs(target, attachCommand(shell, target, { start: false })),
      ATTACH_TIMEOUT_MS,
      false
    )
    const answer = parseAttachAnswer(result.stdout)
    const known = {
      host: target.host,
      remotePlatform: shell === 'posix' ? 'POSIX' : 'Windows',
      ...(answer.version === '' ? {} : { remoteHermesVersion: answer.version })
    }
    // Hermes без работающего шлюза — не отказ: при подключении его шлюз запустится. Сервер
    // AECPilot мы не запускаем, поэтому для него это отказ с действием.
    if (answer.kind === 'ready' || (answer.kind === 'absent' && answer.core.kind === 'hermes')) {
      return { ok: true, ...known }
    }
    const failure = attachFailure(answer, result)
    return { ok: false, ...known, sshError: failure.sshError, error: failure.message }
  } catch (error: unknown) {
    const sshError = error instanceof SshConnectError ? error.sshError : 'unknown'
    return { ok: false, host: target.host, sshError, error: describe(error) }
  }
}
