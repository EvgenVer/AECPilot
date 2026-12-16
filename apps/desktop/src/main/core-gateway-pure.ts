// The window on the core's single gateway — the rules, without processes (task T53.2,
// decision 0017; measured by T53.1: `runtime/contracts/single-gateway-0.23.0.md`).
//
// Which wire the window speaks is decided by WHERE the core is, not by what it answered: the
// core of this machine and the one reached over SSH are gateways (`gateway ensure`, `gateway
// attach`) and speak the canonical protocol with a ticket per connection (decisions 0017, 0030).
// A Hermes reached by address and token is somebody else's `hermes serve`, of any version: the
// window's `HermesGateway` learns its protocol from the ready frame, as their Desktop does, and
// `mainWire` below says the same to the main process. The e2e mock (`AEC_GATEWAY_URL`) stands in
// for the core of the installation it runs as; `AEC_GATEWAY_WIRE=legacy` keeps one fast check of
// the legacy wire. Decided up front so the window can be told before the core is up.

import type { GatewayDial } from '../shared/gateway/client'
import type { RestTarget } from './hermes-rest-pure'

export type CoreWire = 'canonical' | 'legacy'

/** `source` of a session the main process creates (quick input, our commands). Both wires
 *  take only the core's own values since core 1.0 (task T122: `serve` answered
 *  `invalid_params` to `aecpilot-desktop`), so it is `gui`, as their window sends; a 0.2
 *  server, whose `serve` takes any value, accepts it as well. */
export function sessionSource(_wire: CoreWire): string {
  return 'gui'
}

export function coreWire(input: {
  mode: 'local' | 'remote' | 'ssh'
  /** The e2e mock asked for the legacy wire (`AEC_GATEWAY_URL` with `AEC_GATEWAY_WIRE=legacy`). */
  forceLegacy: boolean
}): CoreWire {
  return input.forceLegacy || input.mode === 'remote' ? 'legacy' : 'canonical'
}

/** The wire the main process itself speaks on a live connection: an address may lead to a Hermes
 *  1.0 (`serve` answers with the gateway's protocol and says so in its ready frame) or an older
 *  one. */
export function mainWire(window: CoreWire, ready: Record<string, unknown> | null): CoreWire {
  return ready?.session_authority === true ? 'canonical' : window
}

/**
 * A native-http ticket names one profile, and two routes refuse it unless the request names
 * its profile explicitly (`hermes_cli/dashboard_auth/native_http.py`, `_check_profile_scope`):
 * the cron job list «scans other profiles» by default, and the batched sidebar needs
 * `recents_profile`. On `serve` both defaulted to the launch profile; T53.1 measured 403
 * without the selector and 200 with it. The selector added is the profile the window works
 * in; a request that already names one is left alone.
 */
export function scopeGatewayRestPath(restPath: string, method: string, profile: string): string {
  const url = new URL(restPath, 'http://gateway.invalid')
  const pathname = url.pathname.replace(/\/+$/, '')
  let key: string | null = null
  if (pathname === '/api/cron/jobs' || pathname.startsWith('/api/cron/jobs/')) key = 'profile'
  else if (pathname === '/api/profiles/sessions/sidebar' && method.toUpperCase() === 'GET') {
    key = 'recents_profile'
  }
  if (!key || url.searchParams.get(key)) return restPath
  url.searchParams.set(key, profile)
  return `${url.pathname}${url.search}`
}

/** The profile name of a ticket's home: `default` for the launch home, else the folder name
 *  under `profiles/`. */
export function windowProfile(sessionProfile: string | undefined): string {
  return sessionProfile && sessionProfile.trim() ? sessionProfile.trim() : 'default'
}

/** The canonical wire's subprotocol and the prefix of the protocol that carries the ticket
 *  (`gateway/session_contract.py`, their `openGatewaySocket`). */
export const CANONICAL_GATEWAY_PROTOCOL = 'hermes-gateway-v1'
export const GATEWAY_TICKET_PROTOCOL_PREFIX = 'hermes-gateway-ticket.'
export const GATEWAY_TICKET_HEADER = 'X-Hermes-Gateway-Ticket'

/** The e2e mock on the canonical wire: the same dial as the gateway's — the subprotocol and a
 *  fresh one-use ticket per connection attempt, which the mock refuses to see twice. Only the
 *  minting differs: the real ticket comes from the core's own client over its named pipe, which
 *  the mock does not have. */
export function mockGatewayDial(url: string, mint: () => string): () => Promise<GatewayDial> {
  return async () => ({
    url,
    protocols: [CANONICAL_GATEWAY_PROTOCOL, `${GATEWAY_TICKET_PROTOCOL_PREFIX}${mint()}`]
  })
}

/** The e2e mock's REST on the canonical wire: like `gatewayRestTarget` — a fresh ticket per
 *  request and the profile selector on the routes that need it — at the mock's own address. */
export function mockGatewayRestTarget(
  baseUrl: string,
  windowProfile: () => string,
  mint: () => string
): RestTarget {
  const base = baseUrl.replace(/\/$/, '')
  return {
    host: '',
    port: 0,
    token: '',
    baseUrl: base,
    scopePath: (path, method) => scopeGatewayRestPath(path, method, windowProfile()),
    grant: async () => ({ headers: { [GATEWAY_TICKET_HEADER]: mint() }, baseUrl: base })
  }
}
