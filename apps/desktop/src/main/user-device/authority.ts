/**
 * The judge of «Работа агента на этом компьютере» (task T132, UR73, decision 0030): each agent's
 * mode, what the person allowed, the permits handed to the core, and the commands running here.
 *
 * Ported from Hermes Desktop:
 * Source:  apps/desktop/electron/user-device/authority.ts
 * Commit:  0d1146454c1f98757ec420f14ab480c29dc8367e (v1.0.3)
 * License: MIT — Copyright (c) 2025 Nous Research (shipped in THIRD-PARTY-NOTICES.txt with the core)
 * Edits:
 *   - an action given without asking («всегда», or «разрешить в этом чате») never gets a permit for
 *     the whole chat: the core would stop asking, and main would not see the next command before it
 *     is sent. The chat's permission stays here, and every action gets a permit of its own;
 *   - an action whose text names a source folder is shown to the person first, in any mode. A
 *     command that names one only as it is about to run (its folder is inside a source) is refused
 *     once; the core then asks again, and that question goes to the person;
 *   - main answers the core itself. A window only shows the card, and the permit it gets after
 *     a click holds only once it is sent as the answer to a question main has put and that is still
 *     open; a source folder the card did not name is still asked about;
 *   - agents are told apart by the machine main is connected to, never by what a window says.
 */
import { randomBytes } from 'node:crypto'

import {
  agentUserDeviceMode,
  DEVICE_CANNOT_RUN,
  DEVICE_NOT_THIS,
  DEVICE_REFUSED,
  userDeviceAgentKey,
  withAgentUserDeviceMode,
  type DeviceAuthorizeParams,
  type DeviceAuthorizeResult,
  type DeviceExecParams,
  type DeviceExecResult,
  type DeviceGrantScope,
  type UserDeviceAnswer,
  type UserDeviceMode
} from '../../shared/user-device'
import type { DeviceExecSpec, RunningDeviceExec } from './executor'

/** A permit covers one action; a chat's permission lasts a working day. */
export const PERMIT_TTL_MS = 2 * 60 * 1000
export const CHAT_TTL_MS = 12 * 60 * 60 * 1000

const DEFAULT_TIMEOUT_S = 180
const MAX_TIMEOUT_S = 24 * 60 * 60

// These go to the agent, in its answer about the action; the person reads the agent's words.
export const GIT_BASH_NEEDED =
  'Commands on this computer need Git for Windows. Ask the user to install it from https://git-scm.com/download/win and restart AECPilot.'
const TURNED_OFF = 'Execution on this computer is turned off for this agent.'
const SOURCE_NAMED =
  'The command works in a read-only source folder, so the user has to allow it first.'

const refuse = (message: string): { code: number; message: string; ok: false } => ({
  code: DEVICE_REFUSED,
  message,
  ok: false
})
const notThis = (): { code: number; message: string; ok: false } => ({
  code: DEVICE_NOT_THIS,
  message: 'This is a different computer.',
  ok: false
})

interface Permit {
  call: string
  chat: string
  expiresAt: number
  /** The source folders the person was warned about; the command may name these only. */
  sources: readonly string[]
  /** Given to a window and not yet sent to the core as an answer: covers nothing until then. */
  awaiting?: DeviceGrantScope
}

interface Question {
  call: string
  chat: string
  sources: readonly string[]
}

/** What main does with `device.authorize`: an answer, or a question for the person. */
export type Verdict =
  { answer: UserDeviceAnswer<DeviceAuthorizeResult> } | { ask: true; source: null | string }

export interface UserDeviceAuthorityDeps {
  deviceId: string
  /** Every saved mode, of every machine. */
  agents: Record<string, UserDeviceMode>
  /** The core main is connected to; null — the core of this computer, whose tools run here anyway. */
  machine: () => null | string
  /** The source folders the texts name. */
  namedSources: (texts: readonly (null | string | undefined)[]) => string[]
  shell: () => null | string
  execHost: () => Pick<DeviceExecSpec, 'env' | 'isWindows' | 'spawnCwd'>
  run: (spec: DeviceExecSpec) => RunningDeviceExec
  now?: () => number
}

export class UserDeviceAuthority {
  private modes: Record<string, UserDeviceMode>
  private readonly permits = new Map<string, Permit>()
  /** Chat → until when the person allowed it whole. */
  private readonly allowedChats = new Map<string, number>()
  /** Actions whose command was refused for its source folders: permit's call → those folders. */
  private readonly heldForSource = new Map<string, { chat: string; sources: readonly string[] }>()
  /** Questions on the person's screen, by request id. */
  private readonly questions = new Map<string, Question>()
  private readonly running = new Map<string, { chat: string; exec: RunningDeviceExec }>()
  private readonly now: () => number

  constructor(private readonly deps: UserDeviceAuthorityDeps) {
    this.modes = { ...deps.agents }
    this.now = deps.now ?? Date.now
  }

  /** Every saved mode, for the file. */
  get saved(): Record<string, UserDeviceMode> {
    return { ...this.modes }
  }

  /** The modes of the agents on the connected core. */
  get agents(): Record<string, UserDeviceMode> {
    const machine = this.deps.machine()
    return Object.fromEntries(
      Object.entries(this.modes).filter(([key]) => (JSON.parse(key) as string[])[0] === machine)
    )
  }

  modeFor(profile: null | string): UserDeviceMode {
    return this.deps.machine() === null ? 'off' : agentUserDeviceMode(this, { profile })
  }

  /** The table after *profile* is set to *mode*; nothing changes here until `adopt`. */
  withMode(profile: string, mode: UserDeviceMode): Record<string, UserDeviceMode> {
    const connectionId = this.deps.machine()
    return connectionId === null
      ? this.saved
      : withAgentUserDeviceMode(this.modes, { connectionId, profile }, mode)
  }

  /** The saved table is now *next*. Whoever's mode changed loses permits; whoever is Off, commands. */
  adopt(next: Record<string, UserDeviceMode>): void {
    const before = this.modes
    this.modes = { ...next }
    const changed = (agent: string): boolean => before[agent] !== this.modes[agent]
    this.forget((chat) => changed(agentOfChat(chat)))
    for (const { chat, exec } of this.running.values()) {
      const agent = agentOfChat(chat)
      if (changed(agent) && this.modes[agent] === undefined) exec.cancel()
    }
  }

  /** Another core, or the program is closing: nothing allowed before holds. */
  reset(): void {
    this.forget(() => true)
    this.stopCommands()
  }

  private forget(match: (chat: string) => boolean): void {
    for (const [permit, { chat }] of this.permits) if (match(chat)) this.permits.delete(permit)
    for (const [id, { chat }] of this.questions) if (match(chat)) this.questions.delete(id)
    for (const [call, { chat }] of this.heldForSource) {
      if (match(chat)) this.heldForSource.delete(call)
    }
    for (const chat of this.allowedChats.keys()) if (match(chat)) this.allowedChats.delete(chat)
  }

  /** The connection is lost: nobody waits for an answer to what is on the screen. */
  dropQuestions(): void {
    this.questions.clear()
  }

  stopCommands(): void {
    for (const { exec } of this.running.values()) exec.cancel()
  }

  private chat(profile: null | string, sessionId: string): string {
    const agent = userDeviceAgentKey({ connectionId: this.deps.machine(), profile })
    return JSON.stringify([agent, sessionId])
  }

  /** `device.authorize` with the request's id. */
  authorize(id: string, params: DeviceAuthorizeParams): Verdict {
    if (params.device_id !== this.deps.deviceId) return { answer: notThis() }
    const profile = params.profile ?? null
    const mode = this.modeFor(profile)
    if (mode === 'off') return { answer: { ok: true, result: { denied: true, reason: 'off' } } }

    const chat = this.chat(profile, params.session_id)
    const call = JSON.stringify([chat, params.tool_call_id ?? ''])
    const sources = [
      ...new Set([
        ...this.deps.namedSources([params.summary, params.detail]),
        ...(this.heldForSource.get(call)?.sources ?? [])
      ])
    ]
    this.heldForSource.delete(call)
    if (sources.length === 0 && (mode === 'always' || this.chatAllowed(chat))) {
      return { answer: { ok: true, result: this.permit({ call, chat, sources: [] }) } }
    }
    this.questions.set(id, { call, chat, sources })
    return { ask: true, source: sources.length === 0 ? null : sources.join(', ') }
  }

  private chatAllowed(chat: string): boolean {
    return (this.allowedChats.get(chat) ?? 0) > this.now()
  }

  /** The window asks about a card it is to show: yes while main's own question is open. */
  asks(profile: null | string, sessionId: string): boolean {
    const chat = this.chat(profile, sessionId)
    return [...this.questions.values()].some((question) => question.chat === chat)
  }

  /** The question *id* was withdrawn. */
  closeQuestion(id: string): void {
    this.questions.delete(id)
  }

  /** The window's answer to the question *id* went to the core; its permit holds from now on.
   * False — main has put no such question. */
  answered(id: string, grant: unknown): boolean {
    const question = this.questions.get(id)
    this.questions.delete(id)
    const permit = typeof grant === 'string' ? this.permits.get(grant) : undefined
    if (!permit?.awaiting) return question !== undefined
    if (permit.chat !== question?.chat) {
      this.permits.delete(grant as string)
      return question !== undefined
    }
    if (permit.awaiting === 'session') {
      this.allowedChats.set(permit.chat, this.now() + CHAT_TTL_MS)
    }
    permit.awaiting = undefined
    permit.call = question.call
    permit.sources = question.sources
    return true
  }

  /** The person allowed the card. */
  grant(
    profile: null | string,
    sessionId: string,
    scope: DeviceGrantScope
  ): UserDeviceAnswer<DeviceAuthorizeResult> {
    if (this.modeFor(profile) === 'off') return refuse(TURNED_OFF)
    if (!this.asks(profile, sessionId)) return refuse('Nobody asked for this permission.')
    const chat = this.chat(profile, sessionId)
    return {
      ok: true,
      result: this.permit({ awaiting: scope, call: '', chat, sources: [] })
    }
  }

  private permit(given: Omit<Permit, 'expiresAt'>): DeviceAuthorizeResult {
    for (const [id, { expiresAt }] of this.permits) {
      if (expiresAt <= this.now()) this.permits.delete(id)
    }
    const grant = randomBytes(24).toString('base64url')
    this.permits.set(grant, { ...given, expiresAt: this.now() + PERMIT_TTL_MS })
    return { expires_in_s: PERMIT_TTL_MS / 1000, grant, scope: 'once' }
  }

  async exec(params: DeviceExecParams): Promise<UserDeviceAnswer<DeviceExecResult>> {
    if (params.device_id !== this.deps.deviceId) return notThis()
    const profile = params.profile ?? null
    if (this.modeFor(profile) === 'off') return refuse(TURNED_OFF)

    const chat = this.chat(profile, params.session_id)
    const permit = this.permits.get(params.grant)
    if (!permit || permit.awaiting)
      return refuse('Unknown grant: the user has not allowed this action.')
    if (permit.expiresAt <= this.now()) {
      this.permits.delete(params.grant)
      return refuse('The grant has expired.')
    }
    if (permit.chat !== chat) return refuse('The grant belongs to another chat.')
    // What is fed to the command counts too: `bash -s` runs it.
    const unseen = this.deps
      .namedSources([params.cwd && `cd ${params.cwd}`, params.command, params.stdin])
      .filter((source) => !permit.sources.includes(source))
    if (unseen.length > 0) {
      this.permits.delete(params.grant)
      this.heldForSource.set(permit.call, { chat, sources: [...permit.sources, ...unseen] })
      return refuse(SOURCE_NAMED)
    }
    // The core names each command; a reused live id would leave the first one beyond cancel and Off.
    if (this.running.has(params.exec_id)) {
      return refuse('A command with this exec id is already running.')
    }

    const shell = this.deps.shell()
    if (!shell) return { code: DEVICE_CANNOT_RUN, message: GIT_BASH_NEEDED, ok: false }

    const timeoutS = Math.min(
      Math.max(Number(params.timeout_s) || DEFAULT_TIMEOUT_S, 1),
      MAX_TIMEOUT_S
    )
    const exec = this.deps.run({
      ...this.deps.execHost(),
      command: params.command,
      cwd: params.cwd,
      login: params.login === true,
      shell,
      stdin: params.stdin,
      timeoutMs: timeoutS * 1000
    })
    this.running.set(params.exec_id, { chat, exec })
    try {
      return { ok: true, result: await exec.done }
    } finally {
      this.running.delete(params.exec_id)
    }
  }

  cancel(params: {
    device_id: string
    exec_id: string
    session_id: string
    profile?: null | string
  }): UserDeviceAnswer<{ cancelled: boolean }> {
    if (params.device_id !== this.deps.deviceId) return notThis()
    const entry = this.running.get(params.exec_id)
    const owned = entry?.chat === this.chat(params.profile ?? null, params.session_id)
    if (owned) entry?.exec.cancel()
    return { ok: true, result: { cancelled: owned } }
  }

  release(params: {
    device_id: string
    grant: string
    session_id: string
    profile?: null | string
  }): UserDeviceAnswer<{ released: boolean }> {
    if (params.device_id !== this.deps.deviceId) return notThis()
    const owned =
      this.permits.get(params.grant)?.chat === this.chat(params.profile ?? null, params.session_id)
    if (owned) this.permits.delete(params.grant)
    return { ok: true, result: { released: owned } }
  }
}

const agentOfChat = (chat: string): string => (JSON.parse(chat) as [string, string])[0]
