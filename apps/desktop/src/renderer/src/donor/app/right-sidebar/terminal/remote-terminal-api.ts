/**
 * Vendored from Hermes Desktop — do not refactor. See donor/README.md.
 * Source:  apps/desktop/src/app/right-sidebar/terminal/remote-terminal-api.ts
 * Commit:  0d1146454c1f98757ec420f14ab480c29dc8367e (v1.0.3)
 * License: MIT — Copyright (c) 2025 Nous Research (LICENSE.donor)
 * Edits:
 *   [1] a remote gateway's host terminal is not dialed: their `createBrowserTerminal`
 *       opens a WebSocket from the renderer (SPEC C9 forbids it), so a remote tab gets the
 *       unavailable API ('missing') and the import of `@/lib/browser-terminal` is dropped.
 *       The terminal is not in the product anyway (SPEC HX7-прим.). The ticket and URL
 *       helpers stay, unused
 * (no other edits)
 */
import { LOCAL_CONNECTION_ID } from '@hermes/shared'

import type { DesktopConnectionsRegistry, HermesTerminalSession } from '@/global'
import { hostHas } from '@/lib/host-capabilities'
import { resolveSiblingWsUrl } from '@/lib/sibling-ws-url'

import type { TerminalGateway } from './terminal-gateway'

type TerminalApi = Window['hermesDesktop']['terminal']

// The remote gateway's own host terminal (/api/host-terminal): a shell run by that gateway as its
// user, opened with a one-use ticket the connection's own credential mints. The ticket rides the
// socket's subprotocols, never its URL.
const HOST_TERMINAL_PATH = '/api/host-terminal'
const TICKET_PATH = '/api/webapp/socket-ticket?socket=host-terminal'
const GATEWAY_PROTOCOL = 'hermes-gateway-v1'
const TICKET_PROTOCOL_PREFIX = 'hermes-gateway-ticket.'

/** A URL or Cloud gateway: no SSH tunnel, so its shell is the gateway's host terminal. */
export function runsOnHostTerminal(
  gateway: TerminalGateway | undefined,
  registry: DesktopConnectionsRegistry | null | undefined
): boolean {
  if (!gateway || !hostHas('remoteHostTerminals')) {
    return false
  }

  const kind = registry?.connections.find(connection => connection.id === gateway.connectionId)?.kind

  return kind === 'remote' || kind === 'cloud'
}

/** A remote that predates host terminals answers the ticket route 404. */
function isMissingRoute(error: unknown): boolean {
  const status = (error as { status?: number } | null)?.status
  const message = error instanceof Error ? error.message : String(error ?? '')

  return status === 404 || /\b404\b/.test(message)
}

class HostTerminalTooOld extends Error {}

async function hostTerminalSocket(connectionId: string): Promise<{ url: string; protocols: string[] }> {
  const bridge = window.hermesDesktop

  const minted = await bridge
    .api<{ ticket?: string }>({ connectionId, method: 'POST', path: TICKET_PATH })
    .catch((error: unknown) => {
      throw isMissingRoute(error) ? new HostTerminalTooOld() : error
    })

  if (!minted?.ticket) {
    throw new Error('The remote gateway did not issue a terminal ticket.')
  }

  // Beside the connection's own /api/ws, so a gateway served under a path prefix keeps it.
  const url = await resolveSiblingWsUrl({ connectionId }, HOST_TERMINAL_PATH, { stripGatewayCredential: true })

  return { url, protocols: [GATEWAY_PROTOCOL, `${TICKET_PROTOCOL_PREFIX}${minted.ticket}`] }
}

/** One terminal API per remote gateway, so each tab dials the gateway it was opened on. */
function createRemoteTerminalApi(connectionId: string): TerminalApi {
  // EDIT [1]: no renderer socket to the remote host terminal (SPEC C9).
  return unavailableTerminalApi('missing', connectionId)
}

const remoteApis = new Map<string, TerminalApi>()

/** Whether a tab on `gateway` must wait for the connection list before it can pick its API: a
 *  remote tab restored before the list loads would otherwise bind Electron's PTYs for good. */
export function awaitsConnectionList(
  gateway: TerminalGateway | undefined,
  registry: DesktopConnectionsRegistry | null | undefined
): boolean {
  return !registry && Boolean(gateway && gateway.connectionId !== LOCAL_CONNECTION_ID) && hostHas('remoteHostTerminals')
}

/** The terminal API a tab on `gateway` uses: the remote gateway's host terminal, or Electron's PTYs. */
export function terminalApiFor(
  gateway: TerminalGateway | undefined,
  registry: DesktopConnectionsRegistry | null | undefined
): TerminalApi | undefined {
  if (!gateway || !runsOnHostTerminal(gateway, registry)) {
    return window.hermesDesktop?.terminal
  }

  let api = remoteApis.get(gateway.connectionId)

  if (!api) {
    api = createRemoteTerminalApi(gateway.connectionId)
    remoteApis.set(gateway.connectionId, api)
  }

  return api
}

/** Drop a removed gateway's client: its dial credential is gone, so nothing may reuse it. */
export function forgetRemoteTerminalApi(connectionId: string): void {
  remoteApis.delete(connectionId)
}

/** A tab whose machine cannot be resolved: every start reports why instead of opening a shell. */
export function unavailableTerminalApi(
  reason: NonNullable<HermesTerminalSession['unavailable']>,
  connectionId: string
): TerminalApi {
  return {
    attach: async () => false,
    cwd: async () => null,
    dispose: async () => true,
    onData: () => () => undefined,
    onExit: () => () => undefined,
    resize: async () => false,
    start: async () => ({ connectionId, cwd: '', id: '', shell: '', unavailable: reason }),
    write: async () => false
  }
}
