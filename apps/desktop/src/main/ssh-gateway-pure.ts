/**
 * The commands a client sends over SSH to reach the core's gateway, and how their answers are
 * read (task T131, decision 0030). No processes here — those are in `ssh.ts`.
 *
 * Modeled on Hermes Desktop: apps/desktop/electron/ssh-gateway-attach.ts at v1.0.3 (MIT, (c) 2025
 * Nous Research): `hermes gateway attach [--start] --json` names the running gateway,
 * `hermes gateway tickets --serve --json` mints a one-use ticket per request line. Ours differs in
 * two places:
 *   - an AECPilot server is recognised by its door, `.aecpilot/core.cmd` in the home folder (see
 *     `server-door.ts`). It is attached to, NEVER started: a gateway started from an SSH login
 *     would come up without the model keys (they are encrypted for the server program) and beside
 *     the server's own;
 *   - the ticket command and the port forward are one `ssh` session, so a tunnel without tickets
 *     or tickets without a tunnel cannot exist. Windows OpenSSH has no connection sharing that
 *     would make their separate forwards cheap.
 */

import { assertLocalGatewayEndpoint, type GatewayEndpoint } from './local-gateway'
import { shellQuote, type SshTarget } from './ssh-pure'

export const TICKETS_PROTOCOL = 1

/** Where the AECPilot server leaves the command that runs its core, relative to the home folder
 *  an SSH login starts in. */
export const SERVER_DOOR_DIR = '.aecpilot'
export const SERVER_DOOR_FILE = 'core.cmd'

export type RemoteShell = 'cmd' | 'powershell' | 'posix'

/** One line every login shell answers differently: cmd expands `%OS%`, PowerShell `$env:OS`,
 *  a POSIX shell turns `$env` into nothing and leaves `:OS`. */
export const SHELL_PROBE = 'echo "AECSHELL|%OS%|$env:OS|"'

export function parseShellProbe(stdout: string): RemoteShell | null {
  const line = stdout.split(/\r?\n/).find((text) => text.includes('AECSHELL|'))
  if (!line) return null
  const [, first = '', second = ''] = line.slice(line.indexOf('AECSHELL|')).split('|')
  if (first === 'Windows_NT') return 'cmd'
  if (second === 'Windows_NT') return 'powershell'
  return second === ':OS' ? 'posix' : null
}

/** How the core is run on that machine. */
export type RemoteCore =
  /** The AECPilot server's door. */
  | { kind: 'server' }
  /** A Hermes installation: `hermes` on PATH, or the path from the connection settings. */
  | { kind: 'hermes' }

/** A value that goes into a `cmd` line inside double quotes. Those characters either end the
 *  quotes, expand a variable or start another command: such a path is refused, not escaped. */
function cmdQuote(value: string): string {
  // eslint-disable-next-line no-control-regex -- intended: control characters in a path
  if (/["%!\x00-\x1f]/.test(value)) throw new Error('Unsupported character in a remote path')
  return `"${value}"`
}

/** A POSIX path as the shell takes it; a leading `~/` still means the home folder there. */
function posixPath(value: string): string {
  return value.startsWith('~/') ? `"$HOME"/${shellQuote(value.slice(2))}` : shellQuote(value)
}

/** The profile setting is either a profile name of that Hermes or a path to its home. */
function profileParts(target: SshTarget): { home: string; args: string } {
  const value = target.remoteProfile
  if (value === '') return { home: '', args: ' --profile default' }
  if (/^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(value)) return { home: '', args: ` --profile ${value}` }
  return { home: value, args: ' --profile default' }
}

/** `<core> <verb>` for that shell. `gateway attach` and `gateway tickets` follow the saved active
 *  profile of that machine, so the profile is always named (their `profileArgs`). */
function coreCall(shell: RemoteShell, target: SshTarget, core: RemoteCore, verb: string): string {
  const { home, args } = profileParts(target)
  const tail = verb.startsWith('--') ? ` ${verb}` : `${args} ${verb}`

  if (shell === 'posix') {
    if (core.kind === 'server') return `./${SERVER_DOOR_DIR}/${SERVER_DOOR_FILE}${tail}`
    const env = home === '' ? '' : `HERMES_HOME=${posixPath(home)} `
    const program = target.remoteHermesPath === '' ? 'hermes' : posixPath(target.remoteHermesPath)
    return `${env}${program}${tail}`
  }

  if (core.kind === 'server') return `call ${SERVER_DOOR_DIR}\\${SERVER_DOOR_FILE}${tail}`
  const env = home === '' ? '' : `set ${cmdQuote(`HERMES_HOME=${home}`)}& `
  const program = target.remoteHermesPath === '' ? 'hermes' : cmdQuote(target.remoteHermesPath)
  return `${env}call ${program}${tail}`
}

/** One command line for that login shell. */
function wrap(shell: RemoteShell, line: string): string {
  // `~/.local/bin` is where their installer puts `hermes`; a non-interactive login often has no
  // such folder on PATH.
  if (shell === 'posix') return `sh -c ${shellQuote(`PATH="$HOME/.local/bin:$PATH"; ${line}`)}`
  // OpenSSH for Windows already runs a cmd login as `cmd /c "<line>"`. PowerShell gets the line in
  // single quotes, where neither `$` nor `&` mean anything, and hands it to cmd. Typographic
  // quotes close such a string as well as `'` does, so each is doubled.
  return shell === 'cmd' ? line : `cmd /c '${line.replace(/['\u2018-\u201b]/g, '$&$&')}'`
}

/** Seconds `gateway attach` may take there; the first call after an update prepares the install. */
export const ATTACH_SECONDS = 75

/**
 * Finds the gateway of that machine. With the door present the server is only asked; otherwise
 * Hermes starts its gateway when none runs (`--start`), as its own Desktop does. `start: false`
 * is the «check the connection» button: it starts nothing anywhere.
 */
export function attachCommand(
  shell: RemoteShell,
  target: SshTarget,
  { start = true }: { start?: boolean } = {}
): string {
  const attach = (core: RemoteCore): string =>
    coreCall(
      shell,
      target,
      core,
      `gateway attach${start && core.kind === 'hermes' ? ' --start' : ''} --json --timeout ${ATTACH_SECONDS}`
    )
  const hermes = `echo AECCORE=hermes${shell === 'posix' ? '; ' : '& '}${
    start
      ? ''
      : `${coreCall(shell, target, { kind: 'hermes' }, '--version')}${shell === 'posix' ? '; ' : '& '}`
  }${attach({ kind: 'hermes' })}`
  // A path typed into the settings is the person's choice of the core on that machine.
  if (target.remoteHermesPath !== '') return wrap(shell, hermes)

  const version = start ? '' : coreCall(shell, target, { kind: 'server' }, '--version')
  if (shell === 'posix') {
    const server = `echo AECCORE=server; ${version === '' ? '' : `${version}; `}${attach({ kind: 'server' })}`
    return wrap(
      shell,
      `if [ -f ${SERVER_DOOR_DIR}/${SERVER_DOOR_FILE} ]; then ${server}; else ${hermes}; fi`
    )
  }
  const server = `echo AECCORE=server& ${version === '' ? '' : `${version}& `}${attach({ kind: 'server' })}`
  return wrap(
    shell,
    `if exist ${SERVER_DOOR_DIR}\\${SERVER_DOOR_FILE} (${server}) else (${hermes})`
  )
}

export function ticketsCommand(shell: RemoteShell, target: SshTarget, core: RemoteCore): string {
  return wrap(shell, coreCall(shell, target, core, 'gateway tickets --serve --json'))
}

/** The last JSON object of an output that may also carry a login banner. */
function lastJsonLine(stdout: string): Record<string, unknown> | null {
  for (const line of stdout.split(/\r?\n/).reverse()) {
    const text = line.trim()
    if (!text.startsWith('{')) continue
    try {
      const value: unknown = JSON.parse(text)
      if (value && typeof value === 'object' && !Array.isArray(value)) {
        return value as Record<string, unknown>
      }
    } catch {
      continue
    }
  }
  return null
}

export type AttachAnswer =
  | { kind: 'ready'; core: RemoteCore; endpoint: GatewayEndpoint; version: string }
  /** No gateway runs there. For a server: the AECPilot server program is not running. */
  | { kind: 'absent'; core: RemoteCore; version: string }
  /** The gateway is there but would not be joined; `message` is the core's own sentence. */
  | { kind: 'refused'; core: RemoteCore; message: string; retry: boolean; version: string }
  /** The command gave no verdict: no core there, or one that has no such command. */
  | { kind: 'none'; core: RemoteCore; version: string }

/** Reads one `attachCommand` run. */
export function parseAttachAnswer(stdout: string): AttachAnswer {
  const core: RemoteCore = { kind: /AECCORE=server/.test(stdout) ? 'server' : 'hermes' }
  const version = /^\s*(Hermes[^\r\n]*)/m.exec(stdout)?.[1]?.trim() ?? ''
  const payload = lastJsonLine(stdout)
  if (!payload || typeof payload.state !== 'string') return { kind: 'none', core, version }

  // A restart's after-turn wait still hands out its endpoint (their `attachable`).
  const attachable =
    payload.state === 'ready' ||
    (payload.state === 'draining' && payload.reason_code === 'restart_wait')
  if (attachable && payload.endpoint) {
    const endpoint = payload.endpoint as GatewayEndpoint
    assertLocalGatewayEndpoint(endpoint)
    return { kind: 'ready', core, endpoint, version }
  }
  if (payload.state === 'absent') return { kind: 'absent', core, version }

  const message =
    typeof payload.message === 'string' && payload.message.trim()
      ? payload.message.trim().split(/\r?\n/)[0]
      : `Gateway ${payload.state} (${String(payload.reason_code ?? 'attach_failed')})`
  const retry = payload.state === 'starting' || payload.reason_code === 'ticket_unavailable'
  return { kind: 'refused', core, message, retry, version }
}

/** The first line of `tickets --serve`: the gateway it mints for, or why it refuses. */
export function readTicketsHello(
  line: string,
  endpoint: GatewayEndpoint
): { ok: true } | { ok: false; error: string } {
  const hello = lastJsonLine(line)
  if (!hello) return { ok: false, error: 'Gateway ticket channel answered with no hello' }
  if (hello.type === 'error') {
    const error = hello.error as { message?: unknown; code?: unknown } | undefined
    return {
      ok: false,
      error: `Gateway ticket channel refused: ${String(error?.message ?? error?.code ?? 'unknown')}`
    }
  }
  if (hello.type !== 'hello' || hello.protocol !== TICKETS_PROTOCOL) {
    return { ok: false, error: 'Gateway ticket channel answered with an unknown hello' }
  }
  const other = (hello.endpoint as { instance_id?: unknown } | undefined)?.instance_id
  return other === endpoint.instance_id
    ? { ok: true }
    : { ok: false, error: 'Gateway ticket channel reached another gateway' }
}

/** `host` and port of the gateway on that machine, as `ssh -L` takes them. */
export function remoteAddress(endpoint: GatewayEndpoint): { host: string; port: number } {
  const origin = new URL(endpoint.api_origin)
  return { host: origin.hostname, port: Number(origin.port) }
}
