// Pure unit tests for GatewayClient's event dispatch against fixture frames
// (no network) — every known event type is typed/dispatched correctly, and
// a garbage frame does not crash the client. Also covers request()'s
// happy/error/timeout paths and the reconnect/backoff state machine, all
// driven synchronously via a FakeWebSocket + vitest fake timers (no network,
// no real `serve`).

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { GatewayClient } from './client'
import {
  isGatewayEventOfType,
  type GatewayEvent,
  type GatewayMethodMap,
  type GatewayServerRequest
} from './types'

type Listener = (event: { data: string }) => void

/** Minimal fake WebSocket: no real network, just lets the test push raw
 * message frames into the client via `emit(...)`, capture frames the client
 * sends via `sent`, and drive disconnects via `emitClose()`/`emitError()`. */
class FakeWebSocket {
  static instances: FakeWebSocket[] = []
  static OPEN = 1

  url: string
  protocols: string[] | undefined
  readyState = FakeWebSocket.OPEN
  sent: string[] = []
  private listeners: Record<string, Listener[]> = {}

  constructor(url: string, protocols?: string[]) {
    this.url = url
    this.protocols = protocols
    FakeWebSocket.instances.push(this)
  }

  addEventListener(type: string, cb: Listener): void {
    ;(this.listeners[type] ??= []).push(cb)
  }

  removeEventListener(type: string, cb: Listener): void {
    this.listeners[type] = (this.listeners[type] ?? []).filter((l) => l !== cb)
  }

  send(data: string): void {
    this.sent.push(data)
  }

  close(): void {
    // no-op
  }

  emit(data: string): void {
    for (const cb of this.listeners['message'] ?? []) cb({ data })
  }

  emitClose(): void {
    for (const cb of this.listeners['close'] ?? []) cb({ data: '' })
  }

  emitError(): void {
    for (const cb of this.listeners['error'] ?? []) cb({ data: '' })
  }
}

function frame(type: string, payload?: unknown, sessionId?: string): string {
  return JSON.stringify({
    jsonrpc: '2.0',
    method: 'event',
    params: { type, session_id: sessionId, payload }
  })
}

/** Parses the id out of the last frame the fake socket captured via `send`,
 * assuming it's a JSON-RPC request frame (`{jsonrpc, id, method, params}`). */
function lastSentId(socket: FakeWebSocket): number {
  const raw = socket.sent[socket.sent.length - 1]
  return (JSON.parse(raw) as { id: number }).id
}

describe('GatewayClient event parsing (fixture frames, no network)', () => {
  const originalWebSocket = globalThis.WebSocket

  afterEach(() => {
    globalThis.WebSocket = originalWebSocket
    FakeWebSocket.instances = []
  })

  function makeConnectedClient(): { client: GatewayClient; socket: FakeWebSocket } {
    // @ts-expect-error — fake transport is intentionally not a full WebSocket
    globalThis.WebSocket = FakeWebSocket
    const client = new GatewayClient({ url: 'ws://fixture' })
    void client.connect() // don't await — we drive readiness manually below
    const socket = FakeWebSocket.instances[0]
    return { client, socket }
  }

  it('dispatches gateway.ready and flips state to ready', () => {
    const { client, socket } = makeConnectedClient()
    const states: string[] = []
    client.onStateChange((s) => states.push(s))
    const events: GatewayEvent[] = []
    client.onEvent((e) => events.push(e))

    socket.emit(frame('gateway.ready'))

    expect(states).toContain('ready')
    expect(events).toHaveLength(1)
    expect(events[0].type).toBe('gateway.ready')
  })

  it('on every gateway.ready tells the core it answers server requests (0.21.5)', () => {
    // Без этого объявления ядро 0.21.5 не шлёт клиенту clarify/approval/sudo/secret.
    const { socket } = makeConnectedClient()
    socket.emit(frame('gateway.ready'))

    const sent = socket.sent.map((raw) => JSON.parse(raw) as { method?: string; params?: unknown })
    expect(sent).toContainEqual(
      expect.objectContaining({ method: 'client.capabilities', params: { server_requests: true } })
    )
  })

  it('says it is on the core’s machine only when told so (T126)', () => {
    const declared = (desktopLocal?: boolean): boolean => {
      FakeWebSocket.instances = []
      // @ts-expect-error — fake transport is intentionally not a full WebSocket
      globalThis.WebSocket = FakeWebSocket
      void new GatewayClient({ url: 'ws://fixture', desktopLocal }).connect()
      const socket = FakeWebSocket.instances[0]
      socket.emit(frame('gateway.ready'))
      return socket.sent.some((raw) => raw.includes('"desktop_local":true'))
    }
    expect(declared(true)).toBe(true)
    expect(declared()).toBe(false)
  })

  it('dispatches message.delta with typed payload.text', () => {
    const { socket, client } = makeConnectedClient()
    const events: GatewayEvent[] = []
    client.onEvent((e) => events.push(e))
    socket.emit(frame('gateway.ready'))
    socket.emit(frame('message.delta', { text: 'hello' }, 'sess-1'))

    const delta = events.find((e) => e.type === 'message.delta')
    expect(delta).toBeDefined()
    if (isGatewayEventOfType(delta, 'message.delta')) {
      expect(delta.payload.text).toBe('hello')
    }
  })

  it('dispatches thinking.delta with typed payload.text', () => {
    const { socket, client } = makeConnectedClient()
    const events: GatewayEvent[] = []
    client.onEvent((e) => events.push(e))
    socket.emit(frame('gateway.ready'))
    socket.emit(frame('thinking.delta', { text: 'pondering' }))

    const evt = events.find((e) => e.type === 'thinking.delta')
    expect(evt).toBeDefined()
    if (isGatewayEventOfType(evt, 'thinking.delta')) {
      expect(evt.payload.text).toBe('pondering')
    }
  })

  // Task 1.5.D1: the reasoning stream feeding the chat's collapsible
  // reasoning card. Two separate gateway events (hermes wires them to two
  // different agent callbacks) plus a non-streamed variant.
  it('dispatches reasoning.delta with typed payload.text', () => {
    const { socket, client } = makeConnectedClient()
    const events: GatewayEvent[] = []
    client.onEvent((e) => events.push(e))
    socket.emit(frame('gateway.ready'))
    socket.emit(frame('reasoning.delta', { text: 'weighing options' }))

    const evt = events.find((e) => e.type === 'reasoning.delta')
    expect(evt).toBeDefined()
    if (isGatewayEventOfType(evt, 'reasoning.delta')) {
      expect(evt.payload.text).toBe('weighing options')
    }
  })

  it('dispatches reasoning.available, carrying the optional verbose flag', () => {
    const { socket, client } = makeConnectedClient()
    const events: GatewayEvent[] = []
    client.onEvent((e) => events.push(e))
    socket.emit(frame('gateway.ready'))
    socket.emit(frame('reasoning.available', { text: 'full block', verbose: true }))

    const evt = events.find((e) => e.type === 'reasoning.available')
    expect(evt).toBeDefined()
    if (isGatewayEventOfType(evt, 'reasoning.available')) {
      expect(evt.payload.text).toBe('full block')
      expect(evt.payload.verbose).toBe(true)
    }
  })

  it('keeps reasoning events usable when the optional verbose flag is absent', () => {
    const { socket, client } = makeConnectedClient()
    const events: GatewayEvent[] = []
    client.onEvent((e) => events.push(e))
    socket.emit(frame('gateway.ready'))
    socket.emit(frame('reasoning.delta', { text: 'no flag here' }))

    const evt = events.find((e) => e.type === 'reasoning.delta')
    if (isGatewayEventOfType(evt, 'reasoning.delta')) {
      expect(evt.payload.verbose).toBeUndefined()
      expect(evt.payload.text).toBe('no flag here')
    }
  })

  it('dispatches status.update with kind and text', () => {
    const { socket, client } = makeConnectedClient()
    const events: GatewayEvent[] = []
    client.onEvent((e) => events.push(e))
    socket.emit(frame('gateway.ready'))
    socket.emit(frame('status.update', { kind: 'retry', text: 'retrying...' }))

    const evt = events.find((e) => e.type === 'status.update')
    expect(evt).toBeDefined()
    if (isGatewayEventOfType(evt, 'status.update')) {
      expect(evt.payload.kind).toBe('retry')
      expect(evt.payload.text).toBe('retrying...')
    }
  })

  it('dispatches message.complete with status "complete"', () => {
    const { socket, client } = makeConnectedClient()
    const events: GatewayEvent[] = []
    client.onEvent((e) => events.push(e))
    socket.emit(frame('gateway.ready'))
    socket.emit(frame('message.complete', { text: 'PONG', status: 'complete' }))

    const evt = events.find((e) => e.type === 'message.complete')
    expect(evt).toBeDefined()
    if (isGatewayEventOfType(evt, 'message.complete')) {
      expect(evt.payload.status).toBe('complete')
      expect(evt.payload.text).toBe('PONG')
    }
  })

  it('dispatches message.complete with status "error" (provider error, not a json-rpc error)', () => {
    const { socket, client } = makeConnectedClient()
    const events: GatewayEvent[] = []
    client.onEvent((e) => events.push(e))
    socket.emit(frame('gateway.ready'))
    socket.emit(frame('message.complete', { text: 'HTTP 401: Incorrect API key', status: 'error' }))

    const evt = events.find((e) => e.type === 'message.complete')
    expect(evt).toBeDefined()
    if (isGatewayEventOfType(evt, 'message.complete')) {
      expect(evt.payload.status).toBe('error')
    }
  })

  it('dispatches a top-level "error" event with payload.message', () => {
    const { socket, client } = makeConnectedClient()
    const events: GatewayEvent[] = []
    client.onEvent((e) => events.push(e))
    socket.emit(frame('gateway.ready'))
    socket.emit(frame('error', { message: 'turn dispatcher crashed' }))

    const evt = events.find((e) => e.type === 'error')
    expect(evt).toBeDefined()
    if (isGatewayEventOfType(evt, 'error')) {
      expect(evt.payload.message).toBe('turn dispatcher crashed')
    }
  })

  it('dispatches an unrecognized event type without crashing', () => {
    const { socket, client } = makeConnectedClient()
    const events: GatewayEvent[] = []
    client.onEvent((e) => events.push(e))
    socket.emit(frame('gateway.ready'))
    socket.emit(frame('session.info', { foo: 'bar' }))

    const evt = events.find((e) => e.type === 'session.info')
    expect(evt).toBeDefined()
  })

  it('ignores non-JSON garbage frames without crashing or dispatching', () => {
    const { socket, client } = makeConnectedClient()
    const events: GatewayEvent[] = []
    client.onEvent((e) => events.push(e))
    socket.emit(frame('gateway.ready'))

    expect(() => socket.emit('not json at all {{{')).not.toThrow()
    expect(() => socket.emit('null')).not.toThrow()
    expect(() => socket.emit('42')).not.toThrow()
    expect(() => socket.emit(JSON.stringify({ jsonrpc: '2.0' }))).not.toThrow()

    // only the gateway.ready frame produced a dispatched event
    expect(events).toHaveLength(1)
    expect(events[0].type).toBe('gateway.ready')
  })

  it('ignores a malformed event frame (missing params.type) without crashing', () => {
    const { socket, client } = makeConnectedClient()
    const events: GatewayEvent[] = []
    client.onEvent((e) => events.push(e))
    socket.emit(frame('gateway.ready'))

    expect(() =>
      socket.emit(JSON.stringify({ jsonrpc: '2.0', method: 'event', params: { payload: {} } }))
    ).not.toThrow()

    expect(events).toHaveLength(1)
  })
})

describe('GatewayClient request()', () => {
  const originalWebSocket = globalThis.WebSocket

  afterEach(() => {
    globalThis.WebSocket = originalWebSocket
    FakeWebSocket.instances = []
  })

  function makeReadyClient(): { client: GatewayClient; socket: FakeWebSocket } {
    // @ts-expect-error — fake transport is intentionally not a full WebSocket
    globalThis.WebSocket = FakeWebSocket
    const client = new GatewayClient({ url: 'ws://fixture' })
    void client.connect()
    const socket = FakeWebSocket.instances[0]
    socket.emit(frame('gateway.ready'))
    return { client, socket }
  }

  it('resolves with the result on a matching response frame', async () => {
    const { client, socket } = makeReadyClient()

    const pending = client.request('session.create', { source: 'test' })
    const id = lastSentId(socket)
    socket.emit(JSON.stringify({ jsonrpc: '2.0', id, result: { session_id: 's1' } }))

    await expect(pending).resolves.toEqual({ session_id: 's1' })
  })

  it('rejects with a message containing the code and message text on error response', async () => {
    const { client, socket } = makeReadyClient()

    const pending = client.request('session.create', { source: 'test' })
    const id = lastSentId(socket)
    socket.emit(JSON.stringify({ jsonrpc: '2.0', id, error: { code: 7, message: 'nope' } }))

    await expect(pending).rejects.toThrow('gateway error 7: nope')
  })

  it('rejects on timeout and clears the pending entry (a late response does not throw)', async () => {
    vi.useFakeTimers()
    try {
      const { client, socket } = makeReadyClient()

      const pending = client.request('session.create', { source: 'test' }, 1000)
      const id = lastSentId(socket)
      const assertion = expect(pending).rejects.toThrow(/timed out/)

      await vi.advanceTimersByTimeAsync(1000)
      await assertion

      // late response after timeout must not throw (pending entry is gone)
      expect(() =>
        socket.emit(JSON.stringify({ jsonrpc: '2.0', id, result: { session_id: 'late' } }))
      ).not.toThrow()
    } finally {
      vi.useRealTimers()
    }
  })

  // Task T109: the donor's plugin install dialog tells «the core may still be installing»
  // from a failure by this exact text (`agent-plugins.ts`, `timedOut`), the wording of their
  // own channel (`json-rpc-channel.ts`). A plugin with Python dependencies takes the core
  // longer than the dialog's 120 s, so with another wording the person saw an error and
  // «Повторить» while the plugin was being installed.
  it('words a timeout as the donor channel does, so their callers recognise it', async () => {
    vi.useFakeTimers()
    try {
      const { client } = makeReadyClient()

      const pending = client.request('session.create', { source: 'test' }, 120_000)
      const assertion = expect(pending).rejects.toThrow(
        /^request timed out after 120s: session\.create$/
      )

      await vi.advanceTimersByTimeAsync(120_000)
      await assertion
    } finally {
      vi.useRealTimers()
    }
  })

  it('rejects immediately when not ready, and sends no frame', async () => {
    // @ts-expect-error — fake transport is intentionally not a full WebSocket
    globalThis.WebSocket = FakeWebSocket
    const client = new GatewayClient({ url: 'ws://fixture' })
    void client.connect() // state is 'connecting' — gateway.ready not yet emitted
    const socket = FakeWebSocket.instances[0]

    await expect(client.request('session.create', { source: 'test' })).rejects.toThrow(
      /not connected/
    )
    expect(socket.sent).toHaveLength(0)
  })

  it('rejects an in-flight request when the socket disconnects', async () => {
    const { client, socket } = makeReadyClient()

    const pending = client.request('session.create', { source: 'test' })
    socket.emitClose()

    await expect(pending).rejects.toThrow()
  })
})

describe('GatewayClient reconnect/backoff', () => {
  const originalWebSocket = globalThis.WebSocket

  beforeEach(() => {
    vi.useFakeTimers()
  })

  afterEach(() => {
    vi.useRealTimers()
    globalThis.WebSocket = originalWebSocket
    FakeWebSocket.instances = []
  })

  function makeReadyClient(options: { reconnectMaxAttempts?: number } = {}): {
    client: GatewayClient
    socket: FakeWebSocket
  } {
    // @ts-expect-error — fake transport is intentionally not a full WebSocket
    globalThis.WebSocket = FakeWebSocket
    const client = new GatewayClient({ url: 'ws://fixture', ...options })
    void client.connect()
    const socket = FakeWebSocket.instances[0]
    socket.emit(frame('gateway.ready'))
    return { client, socket }
  }

  it('schedules exactly one reconnect when both error and close fire for the same socket', async () => {
    const { socket } = makeReadyClient()

    socket.emitError()
    socket.emitClose()

    expect(FakeWebSocket.instances).toHaveLength(1) // no new socket yet — still waiting on backoff

    await vi.advanceTimersByTimeAsync(500) // default reconnectMinDelayMs floor (single increment)

    expect(FakeWebSocket.instances).toHaveLength(2) // exactly one new socket was created
  })

  it('does not reconnect if the socket errors/closes before gateway.ready', async () => {
    // @ts-expect-error — fake transport is intentionally not a full WebSocket
    globalThis.WebSocket = FakeWebSocket
    const client = new GatewayClient({ url: 'ws://fixture' })
    const connectPromise = client.connect()
    const socket = FakeWebSocket.instances[0]

    socket.emitClose()

    await expect(connectPromise).rejects.toThrow()

    await vi.advanceTimersByTimeAsync(60000)
    expect(FakeWebSocket.instances).toHaveLength(1) // no reconnect attempt scheduled
  })

  it('does not reconnect after a manual close()', async () => {
    const { client, socket } = makeReadyClient()

    client.close()
    socket.emitClose()

    await vi.advanceTimersByTimeAsync(60000)
    expect(FakeWebSocket.instances).toHaveLength(1) // no reconnect attempt scheduled
  })

  // Decision 0017: a single-gateway ticket admits one socket, so every attempt dials anew.
  it('asks dial() again before every connection attempt and passes its subprotocols', async () => {
    // @ts-expect-error — fake transport is intentionally not a full WebSocket
    globalThis.WebSocket = FakeWebSocket
    let minted = 0
    const client = new GatewayClient({
      dial: async () => {
        minted += 1
        return {
          url: 'ws://127.0.0.1:1/api/ws',
          protocols: ['hermes-gateway-v1', `hermes-gateway-ticket.t${minted}`]
        }
      }
    })
    void client.connect()
    await vi.advanceTimersByTimeAsync(0)
    const first = FakeWebSocket.instances[0]
    expect(first.protocols).toEqual(['hermes-gateway-v1', 'hermes-gateway-ticket.t1'])
    first.emit(frame('gateway.ready'))

    first.emitClose()
    await vi.advanceTimersByTimeAsync(500)

    expect(FakeWebSocket.instances).toHaveLength(2)
    expect(FakeWebSocket.instances[1].protocols).toEqual([
      'hermes-gateway-v1',
      'hermes-gateway-ticket.t2'
    ])
  })

  it('rejects connect() when the first dial fails, and opens no socket', async () => {
    // @ts-expect-error — fake transport is intentionally not a full WebSocket
    globalThis.WebSocket = FakeWebSocket
    const client = new GatewayClient({
      dial: async () => {
        throw new Error('Gateway ticket bootstrap failed')
      }
    })

    await expect(client.connect()).rejects.toThrow(
      'gateway dial failed: Gateway ticket bootstrap failed'
    )
    expect(FakeWebSocket.instances).toHaveLength(0)
  })

  it('settles connect() when close() lands while the dial is still being minted', async () => {
    // @ts-expect-error — fake transport is intentionally not a full WebSocket
    globalThis.WebSocket = FakeWebSocket
    let release: (dial: { url: string }) => void = () => undefined
    const client = new GatewayClient({ dial: () => new Promise((resolve) => (release = resolve)) })
    const connecting = client.connect()

    client.close()
    release({ url: 'ws://127.0.0.1:1/api/ws' })

    await expect(connecting).rejects.toThrow('gateway client closed')
    await vi.advanceTimersByTimeAsync(0)
    expect(FakeWebSocket.instances).toHaveLength(0)
  })

  it('refuses to build without a url or a dial', () => {
    expect(() => new GatewayClient({})).toThrow('needs a url or a dial')
  })

  it('respects reconnectMaxAttempts and ends in closed state', async () => {
    const { client, socket: firstSocket } = makeReadyClient({ reconnectMaxAttempts: 1 })
    const states: string[] = []
    client.onStateChange((s) => states.push(s))

    // 1st disconnect -> allowed (attempt 0 < max 1), schedules a reconnect
    firstSocket.emitClose()
    await vi.advanceTimersByTimeAsync(500)
    expect(FakeWebSocket.instances).toHaveLength(2)

    // 2nd disconnect (from the reconnect socket, still not re-readied) -> attempt 1 >= max 1, gives up
    const secondSocket = FakeWebSocket.instances[1]
    secondSocket.emitClose()
    await vi.advanceTimersByTimeAsync(60000)

    expect(FakeWebSocket.instances).toHaveLength(2) // no further socket created
    expect(states[states.length - 1]).toBe('closed')
  })

  it('resets backoff to the floor delay after reaching gateway.ready again', async () => {
    const { socket: firstSocket } = makeReadyClient()

    // First disconnect -> reconnect after the floor delay (500ms, attempt 0)
    firstSocket.emitClose()
    await vi.advanceTimersByTimeAsync(500)
    expect(FakeWebSocket.instances).toHaveLength(2)

    const secondSocket = FakeWebSocket.instances[1]
    secondSocket.emit(frame('gateway.ready')) // reconnectAttempts resets to 0 here

    // Second disconnect -> should again use the floor delay (500ms), not an escalated one (1000ms)
    secondSocket.emitClose()
    await vi.advanceTimersByTimeAsync(499)
    expect(FakeWebSocket.instances).toHaveLength(2) // not yet — floor delay hasn't elapsed

    await vi.advanceTimersByTimeAsync(1)
    expect(FakeWebSocket.instances).toHaveLength(3) // floor delay elapsed -> new socket
  })
})

// --- Batch 6 events (task 1.6.B6.2) ----------------------------------------
// Contract: docs/history/specs/workbench-panels.md. Every field asserted here is the
// donor's own name — these tests fail if a rename ever slips in, which is the
// point: the payloads are parsed, not re-derived.
describe('batch 6 events: terminal, processes, notifications', () => {
  const originalWebSocket = globalThis.WebSocket

  afterEach(() => {
    globalThis.WebSocket = originalWebSocket
    FakeWebSocket.instances = []
  })

  function makeReady(): { client: GatewayClient; socket: FakeWebSocket } {
    // @ts-expect-error — fake transport is intentionally not a full WebSocket
    globalThis.WebSocket = FakeWebSocket
    const client = new GatewayClient({ url: 'ws://fixture' })
    void client.connect()
    const socket = FakeWebSocket.instances[0]
    socket.emit(frame('gateway.ready'))
    return { client, socket }
  }

  function collect(client: GatewayClient): GatewayEvent[] {
    const events: GatewayEvent[] = []
    client.onEvent((e) => events.push(e))
    return events
  }

  it('dispatches agent.terminal.output with process_id and chunk', () => {
    const { client, socket } = makeReady()
    const events = collect(client)
    socket.emit(frame('agent.terminal.output', { process_id: 'proc-1', chunk: 'hello\r\n' }))

    const evt = events.find((e) => e.type === 'agent.terminal.output')
    expect(evt).toBeDefined()
    if (isGatewayEventOfType(evt, 'agent.terminal.output')) {
      expect(evt.payload.process_id).toBe('proc-1')
      expect(evt.payload.chunk).toBe('hello\r\n')
    }
  })

  it('dispatches terminal.close naming only the process', () => {
    const { client, socket } = makeReady()
    const events = collect(client)
    socket.emit(frame('terminal.close', { process_id: 'proc-1' }))

    const evt = events.find((e) => e.type === 'terminal.close')
    expect(evt).toBeDefined()
    if (isGatewayEventOfType(evt, 'terminal.close')) {
      expect(evt.payload.process_id).toBe('proc-1')
    }
  })

  it('dispatches notification.show with the AgentNotice fields', () => {
    const { client, socket } = makeReady()
    const events = collect(client)
    socket.emit(
      frame('notification.show', {
        text: 'Кредиты закончились',
        level: 'error',
        kind: 'ttl',
        ttl_ms: 5000,
        key: 'credits',
        id: 'n-1'
      })
    )

    const evt = events.find((e) => e.type === 'notification.show')
    expect(evt).toBeDefined()
    if (isGatewayEventOfType(evt, 'notification.show')) {
      expect(evt.payload.text).toBe('Кредиты закончились')
      expect(evt.payload.level).toBe('error')
      expect(evt.payload.kind).toBe('ttl')
      expect(evt.payload.ttl_ms).toBe(5000)
      expect(evt.payload.key).toBe('credits')
    }
  })

  it('dispatches notification.clear addressed by key', () => {
    const { client, socket } = makeReady()
    const events = collect(client)
    socket.emit(frame('notification.clear', { key: 'credits' }))

    const evt = events.find((e) => e.type === 'notification.clear')
    expect(evt).toBeDefined()
    if (isGatewayEventOfType(evt, 'notification.clear')) {
      expect(evt.payload.key).toBe('credits')
    }
  })

  it('dispatches browser.progress with message and level', () => {
    const { client, socket } = makeReady()
    const events = collect(client)
    socket.emit(frame('browser.progress', { message: 'Подключаюсь к браузеру', level: 'info' }))

    const evt = events.find((e) => e.type === 'browser.progress')
    expect(evt).toBeDefined()
    if (isGatewayEventOfType(evt, 'browser.progress')) {
      expect(evt.payload.message).toBe('Подключаюсь к браузеру')
      expect(evt.payload.level).toBe('info')
    }
  })

  // Task 1.6.B6.3, owner decision R8. A type-level pin, checked by `tsc
  // --noEmit`, not by this assertion: the moment `process.stop` is added to
  // GatewayMethodMap, `StopIsAbsent` becomes `never` and the line below stops
  // compiling. Their handler calls the registry's `kill_all()`, which reaps
  // every session's background processes — not just this window's.
  it('keeps process.stop out of the method map (decision R8)', () => {
    type StopIsAbsent = 'process.stop' extends keyof GatewayMethodMap ? never : true
    const absent: StopIsAbsent = true
    expect(absent).toBe(true)
  })
})

// Hermes 0.21.3 replaced the `<kind>.request` event + `<kind>.respond` method
// pairs with requests the GATEWAY makes of the client (task 3.B5в,
// `tui_gateway/server_requests.py`): a frame with a STRING id and a method,
// answered by a response frame with that id. The main-process client is where
// such a frame first lands, so this is where "it is not garbage" is pinned.
describe('server→client requests (hermes 0.21.3)', () => {
  const originalWebSocket = globalThis.WebSocket

  afterEach(() => {
    globalThis.WebSocket = originalWebSocket
    FakeWebSocket.instances = []
  })

  function makeReady(): { client: GatewayClient; socket: FakeWebSocket } {
    // @ts-expect-error — fake transport is intentionally not a full WebSocket
    globalThis.WebSocket = FakeWebSocket
    const client = new GatewayClient({ url: 'ws://fixture' })
    void client.connect()
    const socket = FakeWebSocket.instances[0]
    socket.emit(frame('gateway.ready'))
    return { client, socket }
  }

  function serverRequest(id: string, method: string, params: unknown): string {
    return JSON.stringify({ jsonrpc: '2.0', id, method, params })
  }

  it('dispatches a request frame with its string id, method and params — not as garbage', () => {
    const { client, socket } = makeReady()
    const requests: GatewayServerRequest[] = []
    const events: GatewayEvent[] = []
    client.onServerRequest((r) => requests.push(r))
    client.onEvent((e) => events.push(e))

    socket.emit(
      serverRequest('srq-0a1b2c3d4e5f', 'clarify', { session_id: 's1', question: 'Which?' })
    )

    expect(requests).toEqual([
      {
        id: 'srq-0a1b2c3d4e5f',
        method: 'clarify',
        params: { session_id: 's1', question: 'Which?' },
        replayed: false
      }
    ])
    // A request is not an event: the event listeners (subscribed after
    // gateway.ready) saw nothing.
    expect(events).toEqual([])
  })

  it('tolerates a request frame without params', () => {
    const { client, socket } = makeReady()
    const requests: GatewayServerRequest[] = []
    client.onServerRequest((r) => requests.push(r))

    socket.emit(JSON.stringify({ jsonrpc: '2.0', id: 'srq-1', method: 'window.read' }))

    expect(requests[0]?.params).toEqual({})
  })

  it('answers with a response frame carrying the same id — and only once per id', () => {
    const { client, socket } = makeReady()
    socket.emit(serverRequest('srq-2', 'terminal.read', {}))

    expect(client.respondToServerRequest('srq-2', { result: { value: '' } })).toBe(true)
    expect(client.respondToServerRequest('srq-2', { result: { value: 'again' } })).toBe(false)

    const answers = socket.sent.map((raw) => JSON.parse(raw) as { id: unknown })
    expect(answers.filter((a) => a.id === 'srq-2')).toHaveLength(1)
    expect(JSON.parse(socket.sent[socket.sent.length - 1])).toEqual({
      jsonrpc: '2.0',
      id: 'srq-2',
      result: { value: '' }
    })
  })

  it('answers with an error frame when asked to fail', () => {
    const { client, socket } = makeReady()
    socket.emit(serverRequest('srq-3', 'tour', {}))

    client.respondToServerRequest('srq-3', { error: { code: -32601, message: 'no handler' } })

    expect(JSON.parse(socket.sent[socket.sent.length - 1])).toEqual({
      jsonrpc: '2.0',
      id: 'srq-3',
      error: { code: -32601, message: 'no handler' }
    })
  })

  it('re-delivers open_requests from a resume result as replayed, before the result resolves', async () => {
    const { client, socket } = makeReady()
    const seen: string[] = []
    client.onServerRequest((r) => seen.push(`${r.method}:${r.id}:${r.replayed}`))

    const pending = client.request('session.resume', { session_id: 's1' })
    const id = lastSentId(socket)
    socket.emit(
      JSON.stringify({
        jsonrpc: '2.0',
        id,
        result: {
          session_id: 's1',
          open_requests: [
            { id: 'srq-4', method: 'approval', params: { session_id: 's1', command: 'rm -rf x' } },
            { id: 'not-a-request' },
            'garbage'
          ]
        }
      })
    )

    await pending
    expect(seen).toEqual(['approval:srq-4:true'])
    // The replayed id is open again on the gateway, so it can be answered even
    // if an earlier generation of the same id had been.
    expect(client.respondToServerRequest('srq-4', { result: { choice: 'deny' } })).toBe(true)
  })

  it('dispatches request.cancel as an ordinary event naming the id', () => {
    const { client, socket } = makeReady()
    const events: GatewayEvent[] = []
    client.onEvent((e) => events.push(e))

    socket.emit(
      frame('request.cancel', { id: 'srq-5', method: 'clarify', reason: 'interrupted' }, 's1')
    )

    const cancel = events.find((e) => e.type === 'request.cancel')
    expect(cancel).toBeDefined()
    if (isGatewayEventOfType(cancel, 'request.cancel')) {
      expect(cancel.payload.id).toBe('srq-5')
      expect(cancel.payload.method).toBe('clarify')
    }
  })

  it('keeps the four retired *.respond methods out of the method map', () => {
    type Retired = 'clarify.respond' | 'secret.respond' | 'sudo.respond' | 'terminal.read.respond'
    type Absent = Retired extends keyof GatewayMethodMap ? never : true
    const absent: Absent = true
    expect(absent).toBe(true)
  })
})
