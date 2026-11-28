// The canonical path on the REAL core gateway, which the fast e2e cannot see (technical
// debt found 2026-11-20): the mock accepts any ticket once and leaves 19 methods
// unanswered (`NOT_MODELLED` in `e2e/mock_gateway.py`). Here our own ticket helper
// (`local-gateway-python.ts`) mints the tickets, the socket and REST take them, every
// method the mock does not model is answered by the core, and a rename goes through the
// revision fence. Free — no model — but it starts the pinned core (~1 min), so it runs only
// on request:
//
//   AEC_GATEWAY_PROBE=1 corepack pnpm -C apps/desktop exec vitest run --project node \
//     src/main/real-gateway.test.ts
//
// Works on a temporary copy of runtime/e2e-profile, never on dev-profile; the gateway is
// stopped at the end.

import { cpSync, mkdtempSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { pathToFileURL } from 'node:url'

import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import {
  gatewayEndpointFromEnsure,
  parseGatewayEnsureOutput,
  type GatewayEndpoint
} from './local-gateway'
import {
  closeGatewayTicketBridges,
  mintGatewayTicketWithPython,
  type TicketRuntime
} from './local-gateway-python'

const RUNTIME = path.resolve(__dirname, '../../../../runtime')
const MOCK = path.resolve(__dirname, '../../e2e/mock_gateway.py')
const enabled = process.env.AEC_GATEWAY_PROBE === '1'

interface Serve {
  ensureGateway: () => Promise<{ code: number; stdout: string; stderr?: string }>
  stopGateway: () => Promise<{ code: number }>
  ticketRuntime: () => TicketRuntime
}

/** The methods `e2e/mock_gateway.py` knowingly leaves unanswered, read from the mock. */
function notModelled(): string[] {
  const source = readFileSync(MOCK, 'utf8')
  const block = /NOT_MODELLED = frozenset\(\s*\{([^}]*)\}/.exec(source)?.[1] ?? ''
  return [...block.matchAll(/"([^"]+)"/g)].map((match) => match[1])
}

interface Frame {
  id?: string
  result?: Record<string, unknown>
  error?: { code: number; message: string; data?: unknown }
}

function dial(endpoint: GatewayEndpoint, ticket: string): Promise<WebSocket> {
  const url = `${endpoint.api_origin.replace(/^http/, 'ws')}/api/ws`
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(url, ['hermes-gateway-v1', `hermes-gateway-ticket.${ticket}`])
    const timer = setTimeout(() => reject(new Error('no answer to the upgrade in 15 s')), 15_000)
    ws.addEventListener('open', () => {
      clearTimeout(timer)
      resolve(ws)
    })
    ws.addEventListener('close', (event) => {
      clearTimeout(timer)
      reject(new Error(`closed ${event.code} ${event.reason}`))
    })
  })
}

/** Parameters as the window sends them, where an empty call would ask something else. */
const WINDOW_PARAMS: Record<string, Record<string, unknown>> = {
  'plugins.manage': { action: 'list' }
}

let sequence = 0
function rpc(
  ws: WebSocket,
  method: string,
  params: Record<string, unknown> = {},
  timeoutMs = 30_000
): Promise<Frame> {
  const id = `real-${++sequence}`
  return new Promise((resolve) => {
    const timer = setTimeout(() => {
      ws.removeEventListener('message', onMessage)
      resolve({ id, error: { code: 0, message: 'timeout' } })
    }, timeoutMs)
    function onMessage(event: MessageEvent): void {
      let frame: Frame
      try {
        frame = JSON.parse(String(event.data)) as Frame
      } catch {
        return
      }
      if (frame.id !== id) return
      clearTimeout(timer)
      ws.removeEventListener('message', onMessage)
      resolve(frame)
    }
    ws.addEventListener('message', onMessage)
    ws.send(JSON.stringify({ jsonrpc: '2.0', id, method, params }))
  })
}

let serve: Serve
let endpoint: GatewayEndpoint
let runtime: TicketRuntime
let socket: WebSocket | undefined

describe.runIf(enabled)('the real core gateway (probe)', () => {
  beforeAll(async () => {
    const home = mkdtempSync(path.join(tmpdir(), 'aec-real-gateway-'))
    // `gateway-locks` belongs to a gateway of the original profile, not to a copy.
    cpSync(path.join(RUNTIME, 'e2e-profile'), home, {
      recursive: true,
      filter: (from) => path.basename(from) !== 'gateway-locks'
    })
    process.env.AEC_HERMES_HOME = home
    serve = (await import(
      /* @vite-ignore */ pathToFileURL(path.join(RUNTIME, 'serve.mjs')).href
    )) as Serve
    const ensured = await serve.ensureGateway()
    endpoint = gatewayEndpointFromEnsure(ensured, parseGatewayEnsureOutput(ensured))
    runtime = serve.ticketRuntime()
  }, 180_000)

  afterAll(async () => {
    socket?.close()
    closeGatewayTicketBridges()
    // The gateway is stopped even when a check failed; its profile copy stays in the
    // system temp folder (removing folders there is the owner's call).
    if (serve) expect((await serve.stopGateway()).code).toBe(0)
  }, 120_000)

  it('our helper mints tickets the socket and REST take, each once', async () => {
    const ticket = await mintGatewayTicketWithPython(runtime, endpoint, 'interactive')
    socket = await dial(endpoint, ticket)
    expect(socket.protocol).toBe('hermes-gateway-v1')
    await expect(dial(endpoint, ticket)).rejects.toThrow()

    const rest = await mintGatewayTicketWithPython(runtime, endpoint, 'native-http')
    const headers = { 'X-Hermes-Gateway-Ticket': rest }
    expect((await fetch(`${endpoint.api_origin}/api/sessions`, { headers })).status).toBe(200)
    expect((await fetch(`${endpoint.api_origin}/api/sessions`, { headers })).status).toBe(401)
  }, 120_000)

  it('answers every method the mock does not model', async () => {
    expect(socket).toBeDefined()
    const methods = notModelled()
    expect(methods.length).toBeGreaterThanOrEqual(19)
    const unknown: string[] = []
    for (const method of methods) {
      // The core runs some of them on its slow pool (`_LONG_HANDLERS`): a minute each.
      const frame = await rpc(socket!, method, WINDOW_PARAMS[method] ?? {}, 60_000)
      // An error about the parameters is an answer: the core serves the method.
      if (frame.error && (frame.error.code === -32601 || frame.error.message === 'timeout')) {
        unknown.push(`${method}: ${frame.error.message}`)
      }
    }
    expect(unknown).toEqual([])
  }, 900_000)

  it('a rename passes the revision fence once and is refused on a stale revision', async () => {
    expect(socket).toBeDefined()
    const created = await rpc(socket!, 'session.create', {
      source: 'gui',
      request_id: 'real-create-1'
    })
    expect(created.error).toBeUndefined()
    const sessionId = String(created.result?.session_id)
    const revision = Number(created.result?.revision)
    const rename = (expected: number, request: string): Promise<Frame> =>
      rpc(socket!, 'session.mutate', {
        session_id: sessionId,
        request_id: request,
        expected_revision: expected,
        operation: 'rename',
        payload: { title: 'Проба забора ревизии' }
      })
    const first = await rename(revision, 'real-rename-1')
    expect(first.error).toBeUndefined()
    const stale = await rename(revision, 'real-rename-2')
    expect(stale.error).toBeDefined()
    expect(JSON.stringify(stale.error)).toMatch(/revision/)
  }, 120_000)
})
