// «Работа агента на этом компьютере» (task T132, UR73, decision 0030): the module the main
// process talks to. An agent whose core is on ANOTHER machine may run commands and edit files
// here, if the person has turned it on for that agent.
//
// The core asks through four requests on the connection main holds: `device.authorize` (may
// I?), `device.exec` (run this), `device.cancel`, `device.release`. Main answers them itself and
// shows none of them to a window, with one exception: a question for the person goes out as the
// donor's consent card, and the window's answer comes back to `grant`. In the donor the window
// relays all four; with two windows open each would run the same command.
import { join } from 'node:path'

import {
  DEVICE_CANNOT_RUN,
  DEVICE_REFUSED,
  isUserDeviceMode,
  type DeviceAuthorizeParams,
  type DeviceExecParams,
  type DeviceGrantScope,
  type UserDeviceAnswer,
  type UserDeviceAuthorizeAnswer,
  type UserDeviceDeclaration,
  type UserDeviceMode,
  type UserDeviceState
} from '../../shared/user-device'
import { UserDeviceAuthority } from './authority'
import { userDeviceDeclaration } from './declaration'
import { detectDeviceFacts, type DeviceFacts, type DeviceHost } from './descriptor'
import { deviceExecEnv } from './exec-env'
import { runDeviceExec } from './executor'
import { describeDeviceAction } from './question-text'
import { readUserDeviceSettings, USER_DEVICE_FILE, writeUserDeviceSettings } from './settings'
import { namedSources } from './source-guard'

const SOURCES_TTL_MS = 3000
/** A command outlives a short break of the connection; after a longer one nobody reads its result. */
const ORPHAN_COMMAND_MS = 60_000
/** In place of a folder's name: the list of sources could not be read, so any action may touch one. */
export const SOURCES_UNKNOWN = ''

/** A request of the core, as `GatewayClient` hands it over. */
export interface DeviceRequest {
  id: string
  method: string
  params: Record<string, unknown>
}

type Response = { result: Record<string, unknown> } | { error: { code: number; message: string } }

export interface UserDeviceServiceDeps {
  userDataDir: string
  host: () => DeviceHost
  /** The core this window is connected to, named by its address; null — the one of this computer. */
  machine: () => null | string
  /** Every connected source folder: of the projects opened here and of the one open on the server.
   * Rejects when the list cannot be read. */
  sources: () => Promise<string[]>
  profileNames: () => Promise<string[]>
  respond: (id: string, response: Response) => void
  /** Sends the declaration over the connection. */
  declare: (device: UserDeviceDeclaration) => Promise<unknown>
  /** The mode table changed, or another core is connected: every window re-reads it. */
  changed: (state: UserDeviceState) => void
}

export class UserDeviceService {
  private readonly file: string
  private readonly deviceId: string
  private readonly authority: UserDeviceAuthority
  private knownFacts: DeviceFacts | null = null
  private sources: null | string[] = null
  private sourcesReadAt = -Infinity
  /** Requests whose check of the sources is under way: what is cancelled meanwhile never starts. */
  private readonly checking = new Map<string, { params: Record<string, unknown>; gone: boolean }>()
  private orphanTimer: NodeJS.Timeout | undefined
  private machineSeen: null | string

  constructor(private readonly deps: UserDeviceServiceDeps) {
    this.file = join(deps.userDataDir, USER_DEVICE_FILE)
    const settings = readUserDeviceSettings(this.file)
    this.deviceId = settings.deviceId
    this.machineSeen = deps.machine()
    this.authority = new UserDeviceAuthority({
      agents: settings.agents,
      deviceId: settings.deviceId,
      execHost: () => {
        const { env, home } = deps.host()
        return {
          env: deviceExecEnv(env, this.facts().cuaDriver),
          isWindows: process.platform === 'win32',
          spawnCwd: home
        }
      },
      machine: deps.machine,
      namedSources: (texts) =>
        this.sources === null
          ? [SOURCES_UNKNOWN]
          : namedSources(texts, this.sources, deps.host().home, deps.host().env),
      run: runDeviceExec,
      shell: () => this.facts().shell
    })
  }

  /** Looked up once: it walks the tool folders and starts `where.exe`. */
  private facts(): DeviceFacts {
    return (this.knownFacts ??= detectDeviceFacts(this.deps.host(), this.deviceId))
  }

  state(): UserDeviceState {
    return { agents: this.authority.agents, descriptor: this.facts().descriptor }
  }

  setMode(profile: unknown, mode: unknown): UserDeviceState {
    if (typeof profile === 'string' && profile !== '' && isUserDeviceMode(mode)) {
      if (mode !== this.authority.modeFor(profile)) {
        this.save(this.authority.withMode(profile, mode))
      }
    }
    return this.state()
  }

  /** The agent was deleted (a later one under its name starts Off) or renamed (its mode follows). */
  forgetAgent(profile: unknown, renamedTo?: unknown): UserDeviceState {
    if (typeof profile === 'string' && profile !== '') {
      const mode = this.authority.modeFor(profile)
      if (mode !== 'off') {
        this.save(this.authority.withMode(profile, 'off'))
        if (typeof renamedTo === 'string' && renamedTo !== '') {
          this.save(this.authority.withMode(renamedTo, mode))
        }
      }
    }
    return this.state()
  }

  /** Saved first: a failed save changes nothing here either. */
  private save(agents: Record<string, UserDeviceMode>): void {
    writeUserDeviceSettings(this.file, { agents, deviceId: this.deviceId })
    this.authority.adopt(agents)
    this.deps.changed(this.state())
    void this.declare()
  }

  /** The connection is ready: tell the core what it may use here. */
  async connected(): Promise<void> {
    clearTimeout(this.orphanTimer)
    const machine = this.deps.machine()
    if (machine !== this.machineSeen) {
      this.machineSeen = machine
      this.stop()
      this.deps.changed(this.state())
    }
    await this.declare()
  }

  /** Nobody is turned on → only the install id, so the server learns nothing about this computer. */
  private async declare(): Promise<void> {
    if (this.deps.machine() === null) return
    const enabled = Object.keys(this.authority.agents).length > 0
    try {
      const names = enabled ? await this.deps.profileNames() : []
      const device = userDeviceDeclaration(this.state(), names, this.deps.machine())
      try {
        await this.deps.declare(device)
      } catch (error: unknown) {
        // A server still on core 1.0 refuses the key it does not know; `off_profiles` it reads.
        if (!('on_profiles' in device) || !String(error).includes('on_profiles')) throw error
        const known = { ...device }
        delete known.on_profiles
        await this.deps.declare(known)
      }
    } catch (error: unknown) {
      // A core without this feature refuses the field; its agents simply have no second computer.
      console.warn('aecpilot: this computer was not declared to the core', String(error))
    }
  }

  /** The connection is lost. Its questions end with it; its commands, if it does not come back. */
  disconnected(): void {
    this.authority.dropQuestions()
    for (const request of this.checking.values()) request.gone = true
    clearTimeout(this.orphanTimer)
    this.orphanTimer = setTimeout(() => this.authority.stopCommands(), ORPHAN_COMMAND_MS)
    this.orphanTimer.unref()
  }

  /** Another core is being connected, or the program is closing. */
  stop(): void {
    clearTimeout(this.orphanTimer)
    for (const request of this.checking.values()) request.gone = true
    this.authority.reset()
  }

  /** The core withdrew its question. */
  closeQuestion(id: string): void {
    const request = this.checking.get(id)
    if (request) request.gone = true
    this.authority.closeQuestion(id)
  }

  /** A window's answer went to the core. True — the question was about this computer. */
  answered(id: string, result: Record<string, unknown>): boolean {
    return this.authority.answered(id, result.grant)
  }

  /** Reads the sources, then *act* — unless the request was withdrawn in the meantime. */
  private afterSources(request: DeviceRequest, act: () => void, withdrawn: () => void): void {
    const entry = { gone: false, params: request.params }
    this.checking.set(request.id, entry)
    void this.freshSources().then(() => {
      this.checking.delete(request.id)
      if (entry.gone) withdrawn()
      else act()
    })
  }

  /** `device.cancel` of a command that has not started yet. */
  private cancelChecking({
    exec_id: exec,
    profile,
    session_id: session
  }: Record<string, unknown>): boolean {
    for (const request of this.checking.values()) {
      const { params } = request
      if (
        exec !== undefined &&
        params.exec_id === exec &&
        params.session_id === session &&
        (params.profile ?? null) === (profile ?? null)
      ) {
        request.gone = true
        return true
      }
    }
    return false
  }

  /** True — the request is main's own and is being answered; false — it is for a window.
   * `show` puts a question before the person. */
  handle(request: DeviceRequest, show: (question: DeviceRequest) => void): boolean {
    if (!request.method.startsWith('device.')) return false
    const answer = <T extends object>(given: UserDeviceAnswer<T>): void =>
      this.deps.respond(
        request.id,
        given.ok
          ? { result: Object.fromEntries(Object.entries(given.result)) }
          : { error: { code: given.code, message: given.message } }
      )

    const failed = (error: unknown): void =>
      answer({ code: DEVICE_CANNOT_RUN, message: String(error), ok: false })

    if (request.method === 'device.cancel' && this.cancelChecking(request.params)) {
      answer({ ok: true, result: { cancelled: true } })
    } else if (request.method === 'device.cancel') {
      answer(this.authority.cancel(request.params as Parameters<UserDeviceAuthority['cancel']>[0]))
    } else if (request.method === 'device.release') {
      answer(
        this.authority.release(request.params as Parameters<UserDeviceAuthority['release']>[0])
      )
    } else if (request.method === 'device.exec') {
      this.afterSources(
        request,
        () =>
          void this.authority
            .exec(request.params as unknown as DeviceExecParams)
            .then(answer)
            .catch(failed),
        () => answer({ code: DEVICE_REFUSED, message: 'The command was cancelled.', ok: false })
      )
    } else if (request.method === 'device.authorize') {
      const params = request.params as unknown as DeviceAuthorizeParams
      this.afterSources(
        request,
        () => {
          const verdict = this.authority.authorize(request.id, params)
          if ('answer' in verdict) answer(verdict.answer)
          else {
            const text = describeDeviceAction(params, verdict.source)
            show({ ...request, params: { ...request.params, ...text } })
          }
        },
        () => undefined
      )
    } else {
      answer({ code: -32601, message: `Unknown request: ${request.method}`, ok: false })
    }
    return true
  }

  /** A source connected a moment ago counts. One action is several requests, and the list of a
   * server's project is read over the network, so it is kept for a few seconds. */
  private async freshSources(): Promise<void> {
    if (Date.now() - this.sourcesReadAt < SOURCES_TTL_MS) return
    try {
      this.sources = await this.deps.sources()
      this.sourcesReadAt = Date.now()
    } catch (error: unknown) {
      console.warn('aecpilot: the list of source folders could not be read', String(error))
      this.sources = null
    }
  }

  /** A window is about to show the card of a question main has put to the person. */
  windowAuthorize(params: unknown): UserDeviceAuthorizeAnswer {
    const { profile, session_id: sessionId } = (params ?? {}) as Partial<DeviceAuthorizeParams>
    return this.authority.asks(profile ?? null, String(sessionId ?? ''))
      ? { ok: true, result: { ask: true } }
      : { ok: true, result: { denied: true, reason: 'closed' } }
  }

  grant(
    profile: unknown,
    sessionId: unknown,
    scope: unknown
  ): ReturnType<UserDeviceAuthority['grant']> {
    const wanted: DeviceGrantScope = scope === 'session' ? 'session' : 'once'
    return this.authority.grant(
      typeof profile === 'string' && profile !== '' ? profile : null,
      String(sessionId ?? ''),
      wanted
    )
  }
}
