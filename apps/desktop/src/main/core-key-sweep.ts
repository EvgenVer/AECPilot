// Keys the core writes by itself (stage 6 review, C10/R2).
//
// `PUT /api/env` is not the only way a typed key reaches the core's folder: the key of a custom
// address, of the first-run «own address» row, of a toolset, of a memory provider and of a
// connector travels inside another request, and the core puts it into the profile's env file in
// plain text under a name it makes up itself. Which name — a hash of the address, the row it
// already has — is the core's own rule, so we do not repeat it: the write goes through, then the
// key is moved to our encrypted store, under the same name, and erased from that file. The core
// gets it back through its environment, like every other key.

import {
  canonicalRoute,
  type EnvRows,
  envRows,
  NON_SECRET_ENV_SUFFIX
} from './gateway-passthrough-pure'
import { isStorableKeyName, isStorableKeyValue } from './llm-settings-pure'

const ENDPOINTS = '/api/providers/custom-endpoints'
const KEY_FIELD = /key|token|secret|password|bearer|^env$|^values$/i
/** Names the core makes up for an address or a connector: never shared with anything else. */
const CORE_MADE = /^(?:HERMES_(?:CUSTOM|PROVIDER)_|MCP_)\w+/

const filled = (value: unknown): boolean =>
  typeof value === 'string'
    ? // `${NAME}` is a reference to a key already kept, not a key.
      value.trim() !== '' && !/^\$\{\w+\}$/.test(value.trim())
    : value !== null && typeof value === 'object' && Object.values(value).some(filled)

const carriesKey = (body: unknown): boolean =>
  body !== null &&
  typeof body === 'object' &&
  Object.entries(body).some(([name, value]) => KEY_FIELD.test(name) && filled(value))

/** Whether this REST write makes the core store a key in plain text. */
export function restStoresKey(method: string, path: string, body: unknown): boolean {
  if (method === 'GET' || method === 'DELETE') return false
  const route = canonicalRoute(path)
  return (
    (route === ENDPOINTS ||
      route === '/api/model/set' ||
      route === '/api/mcp/servers' ||
      /^\/api\/(?:memory\/providers|tools\/toolsets)\//.test(route)) &&
    carriesKey(body)
  )
}

export const rpcStoresKey = (method: string): boolean => method === 'mcp.servers.set_api_key'

/** Whether the request takes a custom address, or only its key, away. */
export function restForgetsKey(method: string, path: string, body: unknown): boolean {
  const route = canonicalRoute(path)
  if (method === 'DELETE') return route.startsWith(`${ENDPOINTS}/`)
  return method === 'POST' && route === ENDPOINTS && (body as { api_key?: unknown })?.api_key === ''
}

export interface KeySweepDeps {
  /** The core's REST, in the profile the write is for. */
  ask: (method: 'GET' | 'POST' | 'DELETE', path: string, body?: unknown) => Promise<unknown>
  /** Our encrypted store; false — it could not keep the key. */
  store: (name: string, value: null | string) => boolean
  stored: () => readonly string[]
  restart: () => Promise<unknown>
  notStored: () => string
}

function landed(before: EnvRows, after: EnvRows): string[] {
  return Object.entries(after).flatMap(([name, row]) => {
    if (!row?.is_set || row.channel_managed || !isStorableKeyName(name)) return []
    if (CORE_MADE.test(name)) return [name]
    if (NON_SECRET_ENV_SUFFIX.test(name) && row.category !== 'custom') return []
    const was = before[name]
    return !was?.is_set || was.redacted_value !== row.redacted_value ? [name] : []
  })
}

/** Runs the write, then takes the key it left in the core's folder into our store. */
export async function sweepingKeys<T>(deps: KeySweepDeps, write: () => Promise<T>): Promise<T> {
  const before = envRows(await deps.ask('GET', '/api/env'))
  const answer = await write()
  const names = landed(before, envRows(await deps.ask('GET', '/api/env')))
  let failed = false
  for (const name of names) {
    // The core limits how often it shows a value; a refusal must not leave the key readable.
    const shown = await deps.ask('POST', '/api/env/reveal', { key: name }).catch(() => null)
    const value = (shown as { value?: unknown } | null)?.value
    const kept = isStorableKeyValue(value) && deps.store(name, value)
    // Erased in any case: a key that could not be encrypted is typed again, not left readable.
    await deps.ask('DELETE', '/api/env', { key: name })
    failed ||= !kept
  }
  if (names.length > 0) await deps.restart()
  if (failed) throw new Error(deps.notStored())
  return answer
}

const namedKeys = (answer: unknown): Set<string> =>
  new Set(
    [...JSON.stringify(answer ?? '').matchAll(/"api_key_preview":"\$\{(\w+)\}"/g)].map(
      ([, name]) => name
    )
  )

/** Runs the removal, then drops from our store the keys no custom address names any more. */
export async function forgettingKeys<T>(deps: KeySweepDeps, remove: () => Promise<T>): Promise<T> {
  const before = namedKeys(await deps.ask('GET', ENDPOINTS))
  const answer = await remove()
  const after = namedKeys(await deps.ask('GET', ENDPOINTS))
  const stored = new Set(deps.stored())
  for (const name of before) {
    if (!after.has(name) && stored.has(name) && CORE_MADE.test(name)) deps.store(name, null)
  }
  return answer
}
