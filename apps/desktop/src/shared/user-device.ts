/**
 * «Работа агента на этом компьютере» (task T132, UR73): the shapes main and the window share.
 *
 * Ported from Hermes Desktop:
 * Source:  apps/shared/src/user-device.ts
 * Commit:  0d1146454c1f98757ec420f14ab480c29dc8367e (v1.0.3)
 * License: MIT — Copyright (c) 2025 Nous Research (shipped in THIRD-PARTY-NOTICES.txt with the core)
 * Edits:
 *   - an agent nobody set is Off, not Ask (UR73), so a request that does not name its agent is Off too;
 *   - this window works with one core at a time: main answers with the table of the core it is
 *     connected to, and an agent is looked up in it by profile alone;
 *   - the declaration is built by main (`main/user-device/declaration.ts`), not by the window.
 *
 * The donor's own copy stays in the donor zone untouched and unused: the setting row and the
 * consent card are ours (`renderer/src/aec/user-device/`) and read this file.
 */

export type UserDeviceMode = 'always' | 'ask' | 'off'
export const DEFAULT_USER_DEVICE_MODE: UserDeviceMode = 'off'
export const USER_DEVICE_MODES: readonly UserDeviceMode[] = ['off', 'ask', 'always']

/** `profile: null` — the request did not say which agent it is from. */
export interface UserDeviceAgent {
  connectionId?: null | string
  profile?: null | string
}

export interface UserDeviceDescriptor {
  device_id: string
  mode: 'ask' | 'always'
  os: 'windows' | 'macos' | 'linux'
  os_version: string
  arch: string
  hostname: string
  username: string
  home: string
  shell: string
  shell_available: boolean
  cwd: string
  temp_dir: string
  computer_use?: boolean
  app_version?: string
  off_profiles?: string[]
  on_profiles?: string[]
  connection_id?: string
}

/** Off for everyone: the install id and nothing about the computer. */
export interface UserDeviceOff {
  device_id: string
  mode: 'off'
}

export type UserDeviceDeclaration = UserDeviceDescriptor | UserDeviceOff

/** What the setting row reads: the modes on the connected core, and this computer. */
export interface UserDeviceState {
  /** Agents whose setting is not the default, by `userDeviceAgentKey`. */
  agents: Record<string, UserDeviceMode>
  descriptor: Omit<UserDeviceDescriptor, 'mode' | 'off_profiles'>
}

/** JSON-RPC codes a `device.*` request is refused with (`tui_gateway/contracts/server_requests.py`). */
export const DEVICE_REFUSED = 4403
export const DEVICE_NOT_THIS = 4404
export const DEVICE_CANNOT_RUN = 4500

export type DeviceGrantScope = 'once' | 'session'

export interface DeviceAuthorizeParams {
  session_id: string
  device_id: string
  profile?: string | null
  tool: string
  summary: string
  detail?: string | null
  tool_call_id?: string | null
}

export interface DeviceAuthorizeResult {
  grant?: string | null
  scope?: DeviceGrantScope | null
  expires_in_s?: number | null
  denied?: boolean | null
  reason?: string | null
}

export interface DeviceExecParams {
  session_id: string
  device_id: string
  profile?: string | null
  exec_id: string
  grant: string
  command: string
  login?: boolean
  timeout_s?: number
  stdin?: string | null
  cwd?: string | null
}

export interface DeviceExecResult {
  output: string
  exit_code: number
  truncated?: boolean
}

export type UserDeviceAnswer<T> =
  { ok: false; code: number; message: string } | { ok: true; result: T }

export type UserDeviceAuthorizeAnswer = UserDeviceAnswer<DeviceAuthorizeResult | { ask: true }>

export const isUserDeviceMode = (value: unknown): value is UserDeviceMode =>
  typeof value === 'string' && (USER_DEVICE_MODES as readonly string[]).includes(value)

const profileOf = (agent: UserDeviceAgent): null | string =>
  agent.profile === null ? null : agent.profile || 'default'

/** The key a mode is saved under: the JSON pair `[machine, profile]`. */
export const userDeviceAgentKey = (agent: UserDeviceAgent): string =>
  JSON.stringify([agent.connectionId || 'local', profileOf(agent)])

/** The agent's mode in a table that holds one machine's agents; who is unknown is Off. */
export function agentUserDeviceMode(
  state: Pick<UserDeviceState, 'agents'>,
  agent: UserDeviceAgent
): UserDeviceMode {
  const profile = profileOf(agent)
  if (profile === null) return DEFAULT_USER_DEVICE_MODE
  const saved = Object.entries(state.agents).find(
    ([key]) => (JSON.parse(key) as [string, string])[1] === profile
  )
  return saved?.[1] ?? DEFAULT_USER_DEVICE_MODE
}

/** *agents* with *agent* set to *mode*; an agent back on the default is dropped. */
export function withAgentUserDeviceMode(
  agents: Record<string, UserDeviceMode>,
  agent: UserDeviceAgent,
  mode: UserDeviceMode
): Record<string, UserDeviceMode> {
  const key = userDeviceAgentKey(agent)
  const others = Object.fromEntries(Object.entries(agents).filter(([name]) => name !== key))
  return mode === DEFAULT_USER_DEVICE_MODE ? others : { ...others, [key]: mode }
}
