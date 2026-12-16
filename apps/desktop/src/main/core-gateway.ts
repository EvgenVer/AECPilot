// The window's core is the single gateway (task T53.2, decision 0017). This module owns its
// state in main: the endpoint `gateway ensure` answered, the dial of main's socket and the
// auth headers of REST requests — a fresh one-use ticket each time, minted by the core's
// own client over its named pipe. The rules live in `core-gateway-pure.ts` and
// `local-gateway.ts`; processes are started by `runtime/serve.mjs`.
//
// The gateway of THIS machine lives with the main process (decisions 0017 and 0030): started when
// the app starts, stopped with `gateway stop` when it quits — never killed. The gateway of another
// machine (task T131) is reached over SSH: `ssh.ts` finds it, forwards its port and mints the same
// tickets there. It is never stopped from here.

import type { GatewayDial } from '../shared/gateway/client'
import type { RestTarget } from './hermes-rest-pure'
import { scopeGatewayRestPath } from './core-gateway-pure'
import { mainT } from './i18n'
import type { SshLink } from './ssh'
import {
  gatewayEndpointFromEnsure,
  isStaleLocalGatewayError,
  nativeGrantPurpose,
  nativeGrantRoute,
  parseGatewayEnsureOutput,
  routeProfileName,
  routedTicketEndpoint,
  staleGatewayCode,
  type GatewayEndpoint,
  type GatewayTicketPurpose
} from './local-gateway'
import {
  closeGatewayTicketBridges,
  mintGatewayTicketWithPython,
  type TicketRuntime
} from './local-gateway-python'

interface VerbResult {
  code: number
  stdout: string
  stderr: string
  ms: number
}

/** The part of `runtime/serve.mjs` this module drives. */
export interface GatewayModule {
  ensureGateway(opts: { extraEnv?: Record<string, string> }): Promise<VerbResult>
  stopGateway(): Promise<VerbResult>
  ticketRuntime(): TicketRuntime
}

type Mint = typeof mintGatewayTicketWithPython

/** Where the gateway is and how its tickets are minted. */
interface Source {
  /** Starts or finds the gateway; `assertCurrent` throws once the state was retired. */
  ensure(assertCurrent: () => void): Promise<GatewayEndpoint>
  mint(
    endpoint: GatewayEndpoint,
    route: string,
    purpose: GatewayTicketPurpose,
    method?: string
  ): Promise<string>
  /** Drops whatever a dead gateway left behind, before the next `ensure`. */
  forget(): void
  stop(): Promise<boolean>
}

interface State {
  source: Source
  kind: 'local' | 'ssh'
  endpoint: GatewayEndpoint | undefined
  /** One ensure at a time: a dial and a REST request that both find the owner gone share it. */
  ensuring: Promise<GatewayEndpoint> | undefined
}

let state: State | undefined

/** Thrown when `stopCoreGateway` retired the state a call was working on: whatever it was
 *  doing must not start a gateway again (an orphan on quit, the old environment on a restart). */
const STOPPED = 'Gateway stopped'

function assertCurrent(current: State): void {
  if (state !== current) throw new Error(STOPPED)
}

export function localGatewayEndpoint(): GatewayEndpoint | undefined {
  return state?.kind === 'local' ? state.endpoint : undefined
}

/** True from the first `ensure` until `stopCoreGateway` — also when that ensure failed or
 *  timed out: a gateway it started may still be coming up, and quitting must stop it. */
export function localGatewayActive(): boolean {
  return state?.kind === 'local'
}

/** True while this window works with the gateway of another machine over SSH. */
export function sshGatewayActive(): boolean {
  return state?.kind === 'ssh'
}

/** The gateway of this machine: `gateway ensure` starts it or finds the running one; tickets come
 *  from the core's own client over its named pipe. `extraEnv` is re-read on every ensure: a key
 *  saved since the last start must reach the next one. */
function localSource(
  mod: GatewayModule,
  extraEnv: () => Record<string, string>,
  mint: Mint
): Source {
  return {
    async ensure(assertCurrent) {
      let result = await mod.ensureGateway({ extraEnv: extraEnv() })
      assertCurrent()
      let payload = parseGatewayEnsureOutput(result)
      const stale =
        result.code === 0 && payload.state === 'ready' ? staleGatewayCode(payload) : null
      if (stale) {
        // A gateway left running by an earlier build of the core (a crash before an update)
        // answers model calls 503 «Restart required»: replace it once, then take what answers.
        console.warn(
          `aecpilot: the core gateway runs ${stale.gateway}, this core is ${stale.client}; restarting it`
        )
        await mod.stopGateway()
        assertCurrent()
        result = await mod.ensureGateway({ extraEnv: extraEnv() })
        assertCurrent()
        payload = parseGatewayEnsureOutput(result)
      }
      const endpoint = gatewayEndpointFromEnsure(result, payload)
      console.log(`aecpilot: core gateway ready in ${result.ms} ms (${endpoint.api_origin})`)
      return endpoint
    },
    mint: async (endpoint, route, purpose, method) =>
      mint(mod.ticketRuntime(), await routedTicketEndpoint(endpoint, route, method), purpose),
    forget: closeGatewayTicketBridges,
    async stop() {
      const result = await mod.stopGateway()
      if (result.code !== 0) {
        console.warn(
          `aecpilot: gateway stop exit ${result.code}: ${result.stderr.split(/\r?\n/).pop()}`
        )
      }
      // Task T99: true when no gateway of ours runs any more — what lets the task server
      // forget the port and token that gateway was started with.
      return result.code === 0
    }
  }
}

/** The gateway of another machine over SSH. Nothing to stop there: letting go of it closes our
 *  tunnel and leaves that gateway and its turns running. */
function sshSource(open: () => Promise<SshLink>, close: () => Promise<void>): Source {
  let link: SshLink | undefined
  return {
    async ensure() {
      link = await open()
      console.log('aecpilot: connected to the core gateway over ssh')
      return link.endpoint
    },
    mint(_endpoint, route, purpose, method) {
      if (!link?.alive()) return Promise.reject(new Error('Gateway ticket channel is closed'))
      return link.mint(purpose, routeProfileName(route, method))
    },
    forget: () => undefined,
    async stop() {
      await close()
      return true
    }
  }
}

async function ensureOnce(current: State): Promise<GatewayEndpoint> {
  assertCurrent(current)
  const endpoint = await current.source.ensure(() => assertCurrent(current))
  assertCurrent(current)
  current.endpoint = endpoint
  return endpoint
}

function ensure(current: State): Promise<GatewayEndpoint> {
  current.ensuring ??= ensureOnce(current).finally(() => {
    current.ensuring = undefined
  })
  return current.ensuring
}

/** `gateway ensure` (starts the gateway or finds the running one) → its endpoint. */
export async function startLocalGateway(
  mod: GatewayModule,
  extraEnv: () => Record<string, string>,
  mint: Mint = mintGatewayTicketWithPython
): Promise<GatewayEndpoint> {
  return begin('local', localSource(mod, extraEnv, mint))
}

/** Connects to the gateway `open` finds over SSH. A first attempt that fails leaves nothing
 *  behind: the person sees the reason and decides, requests do not knock again by themselves.
 *  Once it worked, a lost link is opened again by the next dial or request. */
export async function startSshGateway(
  open: () => Promise<SshLink>,
  close: () => Promise<void>
): Promise<GatewayEndpoint> {
  const ready = begin('ssh', sshSource(open, close))
  const mine = state
  try {
    return await ready
  } catch (error: unknown) {
    if (state === mine) state = undefined
    throw error
  }
}

function begin(kind: State['kind'], source: Source): Promise<GatewayEndpoint> {
  state = { kind, source, endpoint: undefined, ensuring: undefined }
  for (const wake of startWaiters.splice(0)) wake()
  return ensure(state)
}

/** Base address of a REST target made before the gateway answered; the grant replaces it. */
const PENDING_ORIGIN = 'http://127.0.0.1'
/** How long a REST request made before the gateway was started waits for that start: the
 *  window opens while main still prepares the profile (filters, plugins) before `ensure`. */
export const GATEWAY_START_WAIT_MS = 90_000

let startWaiters: Array<() => void> = []

/** Resolves once `startLocalGateway` has run (at once when it already has). */
export function gatewayStarted(waitMs = GATEWAY_START_WAIT_MS): Promise<void> {
  if (state) return Promise.resolve()
  return new Promise((resolve, reject) => {
    const wake = (): void => {
      clearTimeout(timer)
      resolve()
    }
    const timer = setTimeout(() => {
      startWaiters = startWaiters.filter((waiter) => waiter !== wake)
      reject(new Error(mainT('common.coreStillStarting')))
    }, waitMs)
    startWaiters.push(wake)
  })
}

/** One more `ensure` of the gateway this app started — after a first start that timed out
 *  (a cold first launch after install can outlast `ensure`'s own 60 s deadline). */
export async function ensureLocalGatewayAgain(): Promise<GatewayEndpoint> {
  if (!state) throw new Error(STOPPED)
  return ensure(state)
}

/** `gateway stop`, then forget the endpoint. Safe to call when nothing was started. Waits for an
 *  `ensure` still under way first: stopping before it finished would answer «not running», and
 *  the gateway it was starting would come up after the app had gone. */
export async function stopCoreGateway(): Promise<boolean> {
  const current = state
  state = undefined
  closeGatewayTicketBridges()
  if (!current) return true
  // Over SSH there is nothing to wait for: closing the link also ends one being opened.
  if (current.kind === 'ssh') return current.source.stop()
  await current.ensuring?.catch(() => undefined)
  return current.source.stop()
}

/** A ticket for `purpose`, minted for the profile `route` names (a URL or a profile name).
 *  A mint against a gone owner ensures once more and retries (their `redialLocalGateway`) —
 *  unless the gateway was stopped meanwhile: a stop disposes the helpers, and that refusal
 *  reads like a gone owner too. */
async function ticket(
  route: string,
  purpose: GatewayTicketPurpose,
  method?: string
): Promise<{ endpoint: GatewayEndpoint; ticket: string }> {
  const current = state
  if (!current) throw new Error(STOPPED)
  const mint = (endpoint: GatewayEndpoint): Promise<string> =>
    current.source.mint(endpoint, route, purpose, method)
  const first = current.endpoint ?? (await ensure(current))
  try {
    return { endpoint: first, ticket: await mint(first) }
  } catch (error: unknown) {
    assertCurrent(current)
    if (!isStaleLocalGatewayError(error)) throw error
    // Two requests may both meet the dead gateway: the first one's new endpoint stays.
    if (current.endpoint === first) {
      current.endpoint = undefined
      current.source.forget()
    }
    const again = current.endpoint ?? (await ensure(current))
    return { endpoint: again, ticket: await mint(again) }
  }
}

/** Main's socket: a fresh interactive (host-scoped) ticket per connection attempt. */
export async function gatewayDial(): Promise<GatewayDial> {
  const { endpoint, ticket: granted } = await ticket('', 'interactive')
  return {
    url: `${endpoint.api_origin.replace(/^http/, 'ws')}/api/ws`,
    protocols: ['hermes-gateway-v1', `hermes-gateway-ticket.${granted}`]
  }
}

/** The REST target of the gateway: the ticket rides `X-Hermes-Gateway-Ticket`, and the
 *  routes that need an explicit profile get the one the window works in. A grant that had to
 *  ensure again answers the new origin too: the ticket is for that gateway, not the old port.
 *
 *  The window asks for REST as soon as it opens — before the gateway was started or while its
 *  first `ensure` still runs. Such a request waits for the gateway (`ticket` ensures when there
 *  is no endpoint yet) instead of failing: the base address is only a placeholder until the
 *  grant answers the real one. */
export function gatewayRestTarget(windowProfile: () => string): RestTarget {
  const endpoint = state?.endpoint
  return {
    host: '',
    port: 0,
    token: '',
    baseUrl: (endpoint?.api_origin ?? PENDING_ORIGIN).replace(/\/$/, ''),
    scopePath: (path, method) => scopeGatewayRestPath(path, method, windowProfile()),
    grant: async (url, method, body) => {
      await gatewayStarted()
      const route = nativeGrantRoute(url, body, method)
      const granted = await ticket(route, nativeGrantPurpose(url, method), method)
      return {
        headers: { 'X-Hermes-Gateway-Ticket': granted.ticket },
        baseUrl: granted.endpoint.api_origin.replace(/\/$/, '')
      }
    }
  }
}
