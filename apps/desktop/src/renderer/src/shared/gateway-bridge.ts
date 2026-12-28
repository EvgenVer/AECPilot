// The one seam the donor's code is always edited at (docs/plan-details.md §Слой донора, edit
// kind 1): their gateway client opens a WebSocket from the renderer and holds
// the session token to do it. SPEC C9 says our renderer does neither — main
// owns the socket, the host, the port and the token — so their client class is
// replaced by this one, which presents the SAME surface over our IPC bridge.
// Their ~200 typed wrappers (`donor/hermes.ts`) then work unedited, and the
// alias `@hermes/shared` (electron.vite.config.ts) is what swaps the class in.
//
// Their surface, matched member for member and signature for signature:
//   request(method, params?, timeoutMs?, signal?)
//   on(type, handler) / onAny / onEvent / onState
//   onRequest(handler) — requests the GATEWAY makes of the window (0.21.3)
//   connect(wsUrl) / close() / connectionState
//
// `connect` and `close` do not touch the connection: it is main's, it is
// already up (or reconnecting) before the window exists, and no renderer is
// allowed to decide otherwise. `connect` still marks the client as DIALED, and
// a client their code builds reports 'idle' until then, as theirs does (D-147):
// their boot dials right before it adopts the profile, and a bridge that was
// 'open' from the first frame let their lists load under the wrong profile. One consequence to know about: their
// multi-profile socket pool (`donor/store/gateway.ts`) opens one client per
// profile, and every instance here listens to main's single event stream — so
// the pool collapses into N aliases of one connection. That is harmless
// because profile routing does not live in the socket here: `switchProfile`
// calls `hermesDesktop.profile.set` → `profiles:use` in main, which moves new
// and resumed sessions with the `profile` parameter on session.create/resume
// (task 1.6.B5.23, owner decision B5-1=C). Do NOT read
// `hermesDesktop.getConnection()` as the guard that makes this safe: it hands
// back the same descriptor for every profile, secondaries included, and never
// null. Pinned by `hermes-desktop-shim.test.ts`.

import type { GatewayRpcOutcome } from '../../../shared/ipc'
import type {
  GatewayConnectionState,
  GatewayEvent,
  GatewayServerRequest
} from '../../../shared/gateway/types'
import type {
  GatewayEvent as DonorTypedEvent,
  GatewayEventName
} from '../donor/hermes-shared/gateway-events'
import {
  type GatewayFailureKind,
  GatewayTransportError
} from '../donor/hermes-shared/gateway-failure'
import { cronBotChatAdd } from '../aec/cron-tick-notice/cron-tick-notice-pure'
import {
  markProvidersWithoutKey,
  noKeyRefusal,
  providerBeingSaved,
  providersWithoutKey,
  type EnvCatalog
} from '../aec/model-keys/model-keys-pure'
import { withPersonalityMeta } from '../aec/personalities/labels'
import { activeAecLocale, aecT } from './i18n/aec-translate'
import { coreNoticeRu } from './i18n/core-notice-ru'
import { approvalRu, pendingApprovalsRu } from './i18n/schedule-card-ru'
import { JsonRpcGatewayError } from '../donor/hermes-shared/json-rpc-channel'

/**
 * Отказ шлюза в ИХ форме. Класс жил только внутри их невендоренного
 * `json-rpc-gateway.ts`, и их код на него смотрит: `use-prompt-actions`
 * спрашивает `err instanceof JsonRpcGatewayError && err.code === 4018`, чтобы
 * отличить «сообщение, к которому откатываются, съела компакция» от любого
 * другого отказа, и читает `data.segment_ordinal`.
 *
 * Живёт здесь, а не в `hermes-shared/index.ts`, потому что бросает его этот
 * файл: обратный порядок дал бы кольцо импортов (`hermes-shared` уже
 * реэкспортирует отсюда `GatewayBridge`). Под именем `@hermes/shared` он
 * по-прежнему доступен — там стоит реэкспорт.
 */
// Since v1.0.3 the error class is theirs (`json-rpc-channel`), the same shape as the
// one that lived here: our bridge throws THEIR class, so their `instanceof` checks and
// `jsonRpcErrorReason` see a gateway refusal exactly as their socket client makes it.
export { JsonRpcGatewayError }

/** What our own client (`shared/gateway/client.ts`) and main say about a lost connection. A reply
 * deadline is worded as theirs, `gatewayFailureKind` reads it from the text. */
const LOST_CONNECTION: ReadonlyArray<readonly [RegExp, GatewayFailureKind]> = [
  [/gateway (?:client )?is not connected$/, 'not_connected'],
  [/^gateway (?:connection|client) (?:closed|error)$/, 'disconnected'],
  [/^gateway (?:socket construction|dial) failed\b/, 'unreachable']
]

/** Итог вызова из главного процесса — обратно в значение или в исключение
 * (находка D-37). Отказ едет через IPC данными, потому что `invoke` доносит
 * только текст; здесь он снова становится ошибкой, и код с данными при нём. */
export function unwrapRpcOutcome<T>(outcome: GatewayRpcOutcome<T>): T {
  if (outcome.ok) return outcome.value
  const { code, message } = outcome.error
  const lost = code === undefined ? LOST_CONNECTION.find(([text]) => text.test(message)) : undefined
  // Their window turns the kind into a sentence of its own and keeps this text as the detail.
  if (lost) throw new GatewayTransportError(lost[1], message)
  throw new JsonRpcGatewayError(outcome.error.message, {
    code: outcome.error.code,
    data: outcome.error.data
  })
}

/** Замечание владельца D-175 (2026-10-06): окно выбора провайдера показывало
 * над списком текст ядра «Hermes is not connected to any AI provider yet. Run
 * `hermes model`…» — по-английски, с именем чужого продукта (SPEC C12) и с
 * советом набрать команды в терминале, которого у нашего человека нет. Причина
 * отказа `setup.runtime_check` с их именем снимается: без неё окно показывает
 * свой обычный экран выбора, а сам отказ (`ok: false`) остаётся как был. */
export function withoutForeignSetupReason<T>(result: T): T {
  if (typeof result !== 'object' || result === null) return result
  const error = (result as { error?: unknown }).error
  if (typeof error !== 'string' || !/hermes/i.test(error)) return result
  return { ...result, error: '' }
}

/** Their event envelope — since 0.21.3 generated from the core's contract
 * (`donor/hermes-shared/gateway-events.ts`, generic in the EVENT NAME, which
 * types the payload), so their `on('gateway.ready', …)` reads `payload.skin`
 * without a cast. The envelope carries `profile`/`connectionId` because their
 * multi-backend registry tags events with them. */
export type DonorGatewayEvent<K extends GatewayEventName = GatewayEventName> = DonorTypedEvent<K>

/** Their state vocabulary, which their components switch on. */
export type DonorConnectionState = 'idle' | 'connecting' | 'open' | 'closed' | 'error'

/** Their client's constructor options. Every one of them describes socket
 * behavior we do not have here; accepted and ignored so their subclass
 * (`HermesGateway`) constructs unedited. */
export interface GatewayClientOptions {
  closedErrorMessage?: string
  connectErrorMessage?: string
  connectTimeoutMs?: number
  createRequestId?: (nextId: number) => number | string
  notConnectedErrorMessage?: string
  requestIdPrefix?: string
  /** Accepted and NOT read (1.1.2): names the window a `prompt.submit` came from. */
  replySurface?: 'desktop' | 'tui' | null
  requestTimeoutMs?: number
  /** Their socket constructor (0.23.0, `openGatewaySocket`). Accepted and never
   * called: main owns the only socket (SPEC C9). */
  socketFactory?: (url: string) => unknown
  /** A request handler threw. Theirs answers -32603 and reports here; so does ours. */
  onRequestHandlerError?: (
    error: Error,
    request: { id: string; method: string; params: Record<string, unknown> }
  ) => void
  /** Accepted and NOT called (donor 0.23.3, task T86): an error frame with no request id
   * (the backend's `-32700` parse-error reply) reaches main's socket, never this bridge —
   * main's client is the one that sees the wire (SPEC C9). */
  onUncorrelatedError?: (error: { code?: number; message: string }) => void
  /** Accepted and NOT called: their channel answers an unhandled request with
   * -32601 and then reports here, ours stays silent on purpose (see `onRequest`). */
  onUnhandledRequest?: (request: {
    id: string
    method: string
    params: Record<string, unknown>
  }) => void
  /** Accepted and NOT called (v1.0.3, task T123): their socket closed (code and reason),
   * for the relay notice. There is no renderer socket; main's client redials itself. */
  onSocketClose?: (event: { code: number; reason: string }) => boolean | void
  /** Accepted and NOT read (v1.0.3): the in-flight-work signal of their stall probe.
   * Main's client runs its own heartbeat (SPEC C9). */
  workingSessionCount?: () => number
}

export interface RestOptions {
  method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE'
  body?: unknown
  timeoutMs?: number
}

/** 'reconnecting' maps to 'connecting' rather than 'error': their components
 * treat 'error' as terminal (they stop retrying and show a failure), while our
 * client is mid-backoff and will come back on its own. */
export function toDonorState(state: GatewayConnectionState): DonorConnectionState {
  switch (state) {
    case 'ready':
      return 'open'
    case 'connecting':
    case 'reconnecting':
      return 'connecting'
    case 'closed':
      return 'closed'
  }
}

type EventHandler = (event: DonorGatewayEvent) => void

/** Their `ServerRequest` (`apps/shared/src/json-rpc-channel.ts`), shape for
 * shape: a request the gateway makes of the window, with the two ways to
 * answer it bound to the request's own id. `replayed` marks a request that
 * came back through `open_requests` after a reconnect. */
export interface DonorServerRequest {
  id: string
  method: string
  params: Record<string, unknown> & { session_id?: string }
  respond: (result: Record<string, unknown>) => boolean | void
  fail: (code: number, message: string) => void
  /** Their "this window is not showing the session" abstention (0.22.2). Ours
   * never sets it: there is one window, and leaving it unset keeps the old
   * behaviour — the core waits for the owner's answer — which their handlers
   * already treat as the fallback (`request.decline?.(…)`). */
  decline?: (message: string) => void
  replayed?: boolean
}

/** Their handler contract: return `false` to decline, and the next handler
 * is tried. */
export type DonorServerRequestHandler = (request: DonorServerRequest) => boolean | void

const ANY = '*'

export class GatewayBridge {
  private state: GatewayConnectionState = 'closed'
  private readonly handlers = new Map<string, Set<EventHandler>>()
  private readonly stateHandlers = new Set<(state: DonorConnectionState) => void>()
  private readonly requestHandlers: DonorServerRequestHandler[] = []
  private readonly disposers: (() => void)[] = []
  private readonly api: Window['aecpilot']
  private readonly onRequestHandlerError: GatewayClientOptions['onRequestHandlerError']
  /** Their clients start undialed; ours (the shared bridge, tests) do not. */
  private dialed: boolean
  /** Live `gateway.ready` frames seen; `connect()` skips its replay when one arrived meanwhile. */
  private liveReadyCount = 0
  private readonly hydrated: Promise<void>

  constructor(optionsOrApi?: GatewayClientOptions | Window['aecpilot']) {
    // Their subclass passes options; our tests pass a stub API. Telling them
    // apart by a member no options object has keeps both call sites honest.
    this.api =
      optionsOrApi && 'gatewayRpc' in optionsOrApi
        ? (optionsOrApi as Window['aecpilot'])
        : window.aecpilot
    this.onRequestHandlerError =
      optionsOrApi && !('gatewayRpc' in optionsOrApi)
        ? optionsOrApi.onRequestHandlerError
        : undefined
    this.dialed = !(optionsOrApi && !('gatewayRpc' in optionsOrApi))

    this.disposers.push(
      this.api.onChatEvent((event: GatewayEvent) => {
        if ((event as { type?: string }).type === 'gateway.ready') this.liveReadyCount += 1
        this.dispatch(inWindowLanguage(event as DonorGatewayEvent))
      }),
      this.api.onGatewayState((state) => {
        this.setState(state)
      }),
      this.api.onGatewayServerRequest((request: GatewayServerRequest) => {
        this.deliverServerRequest(request)
      })
    )
    // Main can reach 'ready' before this renderer mounts, so the push channel
    // alone would leave every consumer stuck at 'closed'.
    this.hydrated = this.api.getGatewayState().then((state) => {
      this.setState(state)
    })
  }

  get connectionState(): DonorConnectionState {
    return this.transportState()
  }

  /** Main's connection as it is. Their subclass overrides `connectionState` and says
   * 'connecting' until the wire is known, so what subscribers are told is read here: their
   * readiness gate holds an 'open' back and hands it on itself. */
  private transportState(): DonorConnectionState {
    return this.dialed ? toDonorState(this.state) : 'idle'
  }

  /** Marks this client dialed and reports main's state from then on; the
   * connection itself is main's. Argument-taking so their boot and pool code,
   * which awaits `connect(wsUrl)`, runs unedited — the URL is theirs to
   * compute and ours to ignore. */
  async connect(_wsUrl?: string): Promise<void> {
    await this.hydrated
    if (!this.dialed) {
      this.dialed = true
      this.emitState()
    }
    // Core 0.23.0 (task T52): their client counts a dial ready only at the
    // first `gateway.ready` its own socket delivers, and waits for it before
    // any request. Main received that frame when IT connected — usually before
    // this window existed — so every connect() hands the last one on. While
    // main has none yet, the live frame arrives through `onChatEvent` instead.
    // A live frame that arrived while we asked main already reached their client — the
    // same ready twice would be harmless, but it is a second readiness for one dial.
    const liveBefore = this.liveReadyCount
    const ready = await this.api.getGatewayReady?.()
    if (ready && this.liveReadyCount === liveBefore) {
      this.dispatch({ type: 'gateway.ready', payload: ready } as DonorGatewayEvent)
    }
  }

  /** No-op, for the same reason — a renderer closing main's socket would take
   * the connection away from every other window. */
  close(_reason?: string): void {}

  /** Theirs (1.1.2): told once why this client closes its own socket, for the log. The renderer
   * closes none, so nothing calls it. */
  protected onClientClose(_reason: string): void {}

  /** Theirs (1.1.2): fires when the core's handshake answer turns a presence capability on.
   * Ours never turns on (see `clientActivity`). */
  onCapabilitiesChange(_handler: () => void): () => void {
    return () => {}
  }

  /** Their client drops its socket generation here after an ambiguous outcome
   * (0.23.0: a failed protocol negotiation, a missed heartbeat). There is no
   * renderer socket to drop; main's client runs its own heartbeat and redial. */
  invalidate(_message?: string, _reason?: string): void {}

  /** Theirs: the dialing client is the Desktop on the backend's own machine,
   * which their channel then tells the core. Main does the dialing and the
   * handshake (`client.capabilities` in `shared/gateway/client.ts`), so the
   * renderer claims nothing — their own default. */
  protected isDesktopLocal(): boolean {
    return false
  }

  /** Theirs: the core admitted `clarify_batch` on `prompt.submit` through
   * `client.capabilities`. Main's handshake declares `server_requests` only, so
   * the core asks one card per question, which their composer handles. */
  protected get backendClarifyBatch(): boolean {
    return false
  }

  // --- v1.0.3 (task T123): members their 1.0 client grew. Main owns the socket and
  // the handshake, so each answers what the renderer can honestly say today; T131
  // (the canonical wire) and T132 (this computer for an agent elsewhere) give them
  // their real answers.

  /** Theirs: the backend keeps `client.activity` presence reports. Main's handshake
   * does not ask, so the renderer sends none — the core treats that as "no claim". */
  get clientActivity(): boolean {
    return false
  }

  /** Theirs: the backend keeps a connection-level presence record. See `clientActivity`. */
  get clientActivityConnection(): boolean {
    return false
  }

  /** Theirs: cursor-paged project trees and sessions. Off: their stores read the
   * unpaged lists, as against a backend that never offered paging. */
  get projectSessionsPaging(): boolean {
    return false
  }

  /** Theirs: settles once `client.capabilities` has answered. Main has done its
   * handshake before the bridge reports `open`, so there is nothing to wait for. */
  waitForCapabilities(): Promise<void> {
    return Promise.resolve()
  }

  /** Theirs: the last socket close (code and reason), for the relay-lost notice.
   * The renderer has no socket; main's reconnect reports through the state. */
  get lastSocketClose(): { code: number; reason: string } | null {
    return null
  }

  /** Theirs: who is dialing, sent in the canonical `client.hello`. Main says hello
   * (T131), so the renderer's answer is never sent. */
  protected clientIdentity(): Promise<unknown> {
    return Promise.resolve(null)
  }

  /** Theirs (1.1.2): the same identity, known at once. Never sent either. */
  protected clientIdentitySync(): unknown {
    return null
  }

  /** Theirs (1.1.2): the chat whose missed events a reconnect brings first. Main catches
   * sessions up itself. */
  protected replayFirst(): string | undefined {
    return undefined
  }

  /** Theirs: the user's own computer this client lets an agent on ANOTHER machine act on
   * (`client.capabilities` `device`). Main holds the socket, so main declares it (T132,
   * `main/user-device/service.ts`); the renderer has nothing to send. */
  protected userDevice(): unknown {
    return null
  }

  /** Theirs: re-send the user device declaration after the setting changes. Main does it
   * when it saves the setting. */
  redeclareDevice(): void {}

  /** Theirs: which profile a session replayed in the canonical `client.hello` belongs
   * to. Main says hello (T131), so the renderer is never asked. */
  protected resolveHelloReplayProfile(
    _sessionId: string,
    _epoch: string | undefined
  ): string | null | undefined {
    return undefined
  }

  // --8<-- [start:bridge_request]
  request<T = unknown>(
    method: string,
    params: Record<string, unknown> = {},
    timeoutMs?: number,
    signal?: AbortSignal
  ): Promise<T> {
    if (signal?.aborted) {
      return Promise.reject(new DOMException('Aborted', 'AbortError'))
    }

    // D-163: где будет виден результат рутины специалиста (она заводится этим путём,
    // D-135). Импорт ленивый: `notice` тянет их хранилища, а те — этот модуль.
    if (cronBotChatAdd(method, params)) {
      void import('../aec/cron-tick-notice/notice').then((m) => m.noticeBotChatResult())
    }

    let call = this.keyAwareCall<T>(method, params, timeoutMs)
    // The cards that wait, read again when a chat is opened or the window reloaded.
    if (activeAecLocale() === 'ru') call = call.then(pendingApprovalsRu)
    if (!signal) return call

    // The IPC call itself cannot be cancelled — main will finish it and drop
    // the result. Abort only settles the promise the caller is waiting on,
    // which is all their callers use it for (a component unmounting).
    return new Promise<T>((resolve, reject) => {
      const onAbort = (): void => reject(new DOMException('Aborted', 'AbortError'))
      signal.addEventListener('abort', onAbort, { once: true })
      call.then(resolve, reject).finally(() => signal.removeEventListener('abort', onAbort))
    })
  }
  // --8<-- [end:bridge_request]

  /** D-109 (задача 3F.D3): провайдер без ключа подписан «нет ключа» в
   * `model.options`, а запись профиля с ним отклоняется до ядра — иначе
   * специалист сохранится и сломается на первом ходу. */
  private keyAwareCall<T>(
    method: string,
    params: Record<string, unknown>,
    timeoutMs?: number
  ): Promise<T> {
    const send = (): Promise<T> =>
      this.api.gatewayRpc<T>(method, params, timeoutMs).then(unwrapRpcOutcome<T>)

    if (method === 'model.options') {
      return Promise.all([send(), this.providersWithoutKey()]).then(([options, missing]) =>
        markProvidersWithoutKey(options, missing, aecT('modelKeys.noKeyMark'))
      )
    }
    if (method === 'setup.runtime_check') return send().then(withoutForeignSetupReason)
    // T128 (UR72): the core describes its ready-made personalities in English.
    if (method === 'complete.slash') {
      return send().then((answer) => withPersonalityMeta(params.text, answer))
    }
    const provider = providerBeingSaved(method, params)
    if (provider) {
      return this.providersWithoutKey().then((missing) =>
        missing.has(provider)
          ? Promise.reject(
              new Error(noKeyRefusal(provider, (name) => aecT('modelKeys.noKeyRefusal', name)))
            )
          : send()
      )
    }
    return send()
  }

  /** Каталог ядра плюс наше хранилище (только имена переменных). Что-то не
   * прочиталось — берём последний прочитанный ответ, а если его ещё не было, не
   * помечаем и не мешаем: это подсказка, а не замок. Ядро сразу после старта
   * отвечает на `/api/env` дольше 15 с (замер 29.09.2026), и без памяти о
   * прошлом ответе пометки пропадали целиком. */
  private providersWithoutKey(): Promise<Set<string>> {
    return Promise.resolve()
      .then(async () => {
        const env = await this.rest<EnvCatalog>('/api/env')
        const { keys } = await this.api.getProviderKeys(Object.keys(env ?? {}))
        const stored = new Set(keys.filter((k) => k.hasKey).map((k) => k.envVar))
        this.lastWithoutKey = providersWithoutKey(env, stored)
        return this.lastWithoutKey
      })
      .catch(() => this.lastWithoutKey ?? new Set<string>())
  }

  private lastWithoutKey: Set<string> | null = null

  /** Subscribes to one event type. Returns an unsubscribe function. Their
   * signature: the name types the payload. */
  on<K extends GatewayEventName>(
    type: K,
    handler: (event: DonorGatewayEvent<K>) => void
  ): () => void {
    const set = this.handlers.get(type) ?? new Set<EventHandler>()
    set.add(handler as EventHandler)
    this.handlers.set(type, set)
    return () => {
      set.delete(handler as EventHandler)
    }
  }

  /** Subscribes to every event. `*` is a client-side wildcard, not a wire
   * name — the same trick as their hub. */
  onAny(handler: EventHandler): () => void {
    return this.on(ANY as GatewayEventName, handler as (event: DonorGatewayEvent) => void)
  }

  /** Their alias for `onAny`. */
  onEvent(handler: EventHandler): () => void {
    return this.onAny(handler)
  }

  /** Subscribes to requests the gateway makes of this window (hermes 0.21.3:
   * clarify, approval, secret, sudo, terminal/preview reads, MCP-setup consent,
   * a tour step). Handlers run in registration order until one accepts —
   * anything but `false` — the same contract as their
   * `JsonRpcRequestChannel.onRequest`.
   *
   * ONE DIFFERENCE, on purpose: their channel answers an unhandled request
   * with -32601 at once, because their socket belongs to exactly one window.
   * Ours is shared by every window (see the header), so a window with no
   * handler must stay silent — another window may be the one to answer — and
   * the gateway's own deadline is the backstop. Returns an unsubscribe
   * function. */
  onRequest(handler: DonorServerRequestHandler): () => void {
    this.requestHandlers.push(handler)
    return () => {
      const index = this.requestHandlers.indexOf(handler)
      if (index >= 0) this.requestHandlers.splice(index, 1)
    }
  }

  /** Subscribes to connection-state changes, and fires once immediately with
   * the current state — their components rely on that first call. */
  onState(handler: (state: DonorConnectionState) => void): () => void {
    this.stateHandlers.add(handler)
    handler(this.connectionState)
    return () => {
      this.stateHandlers.delete(handler)
    }
  }

  /** One REST call against the same process, for the routes JSON-RPC does not
   * cover. Not part of their client's surface — their REST goes through
   * `window.hermesDesktop.api`, which our shim routes here. */
  rest<T = unknown>(path: string, options: RestOptions = {}): Promise<T> {
    return this.api.gatewayRest<T>(path, options)
  }

  /** Their reconnect replay (hermes 0.21.5) keeps per-session seq watermarks
   * on the renderer's socket. Ours has no socket: main owns the connection and
   * catches a session up itself (`session.events.since`, 3.B5в). So there is
   * nothing to report — the answer their client gives with replay disabled. */
  getSeqWatermarks(): Record<string, number> {
    return {}
  }

  /** No replay runs in this window, so no read has to wait for one —
   * `undefined` is their "no barrier" answer. */
  sessionReplayBarrier(_sessionId: string): Promise<boolean> | undefined {
    return undefined
  }

  /** Drops every IPC subscription this bridge holds. */
  dispose(): void {
    for (const dispose of this.disposers.splice(0)) dispose()
    this.handlers.clear()
    this.stateHandlers.clear()
    this.requestHandlers.splice(0)
  }

  private deliverServerRequest(incoming: GatewayServerRequest): void {
    // First answer wins, here and again in main: a card that answers twice is
    // a no-op on the wire, as in their channel.
    let settled = false
    const send = (
      answer: { result: Record<string, unknown> } | { error: { code: number; message: string } }
    ): void => {
      if (settled) return
      settled = true
      void this.api.respondGatewayServerRequest(incoming.id, answer).catch(() => {
        // The connection is gone; the gateway withdraws the request itself.
      })
    }
    const request: DonorServerRequest = {
      id: incoming.id,
      method: incoming.method,
      params: activeAecLocale() === 'ru' ? approvalRu(incoming.params) : incoming.params,
      replayed: incoming.replayed,
      respond: (result) => send({ result }),
      fail: (code, message) => send({ error: { code, message } })
    }
    for (const handler of [...this.requestHandlers]) {
      let accepted: boolean | void
      try {
        accepted = handler(request)
      } catch (error) {
        // Their channel's contract (0.21.5): a crashed handler answers -32603
        // rather than leaving the agent waiting out the gateway's deadline.
        request.fail(-32603, 'server request handler failed')
        this.onRequestHandlerError?.(
          error instanceof Error ? error : new Error(String(error)),
          incoming
        )
        return
      }
      if (accepted !== false) return
    }
  }

  private setState(state: GatewayConnectionState): void {
    this.state = state
    if (this.dialed) this.emitState()
  }

  private emitState(): void {
    const mapped = this.transportState()
    for (const handler of this.stateHandlers) handler(mapped)
  }

  private dispatch(event: DonorGatewayEvent): void {
    // Full review L22: one subscriber that throws (ours or the donor's) must not
    // keep the event from the rest.
    for (const handler of [
      ...(this.handlers.get(event.type) ?? []),
      ...(this.handlers.get(ANY) ?? [])
    ]) {
      try {
        handler(event)
      } catch (error) {
        console.error(`[gateway] a subscriber of ${event.type} failed:`, error)
      }
    }
  }
}

/** The core's own progress notices are English; the person reads them in the window's language. */
function inWindowLanguage(event: DonorGatewayEvent): DonorGatewayEvent {
  if (event.type === 'approval.request' && activeAecLocale() === 'ru') {
    return { ...event, payload: approvalRu(event.payload) } as DonorGatewayEvent
  }
  if (event.type !== 'status.update' && event.type !== 'thinking.delta') return event
  const payload = event.payload as { text?: unknown } | undefined
  if (typeof payload?.text !== 'string' || activeAecLocale() !== 'ru') return event
  const text = coreNoticeRu(payload.text)
  return text === payload.text
    ? event
    : ({ ...event, payload: { ...payload, text } } as DonorGatewayEvent)
}

let shared: GatewayBridge | undefined

/** The process-wide bridge. Created lazily so a test can construct its own
 * against a stub API without the module import having already touched
 * `window.aecpilot`. */
export function gatewayBridge(): GatewayBridge {
  shared ??= new GatewayBridge()
  return shared
}
