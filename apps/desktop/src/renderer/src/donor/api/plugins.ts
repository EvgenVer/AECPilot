/**
 * Vendored from Hermes Desktop — do not refactor. See donor/README.md.
 * Source:  apps/desktop/src/api/plugins.ts
 * Commit:  0d1146454c1f98757ec420f14ab480c29dc8367e (v1.0.3)
 * License: MIT — Copyright (c) 2025 Nous Research (LICENSE.donor)
 * Edits:
 *   [5] their product name in user-visible strings → ours (SPEC C12)
 *   [3] removed `pluginSocket` (core plugin catalog is a non-goal, HX5) with its
 *       dial helpers and the `isStableOpen` / `pluginSocketPathFor` / `reconnectBackoffDelayMs`
 *       imports it was the only caller of
 * (no other edits)
 */

import type { ReadableAtom } from 'nanostores'

import type { HermesConnection } from '@/global'
import { hostHas } from '@/lib/host-capabilities'
import { RECONNECT_ATTEMPT_TIMEOUT_MS, withTimeout } from '@/lib/with-timeout'

import {
  $apiRequestScope,
  getApiRequestConnection,
  getApiRequestProfile,
  hermesApi,
  type OwnerScope,
  profileScoped
} from './client'

/** The (connection, profile) a plugin's backend call goes to. */
interface PluginRequestScope {
  connectionId: null | string
  profile: null | string
}

// The agent a plugin is used for (`$focusedAgentOwner`), pushed from store/focused-agent — the same
// no-store-import seam as setSessionOwnerResolver. Unset (no store loaded), calls ride the ambient scope.
let $pluginOwner: null | ReadableAtom<null | OwnerScope> = null

export function setPluginRequestOwner(owner: null | ReadableAtom<null | OwnerScope>): void {
  $pluginOwner = owner
}

/** The agent the plugin is used for when known, else the window's ambient scope. */
function pluginRequestScope(): PluginRequestScope {
  const owner = $pluginOwner?.get()

  return {
    connectionId: owner?.connectionId || getApiRequestConnection(),
    profile: owner?.profile || getApiRequestProfile()
  }
}

/** Resolve the ACTIVE backend's connection descriptor, (connectionId,
 *  profile)-scoped — mirroring how store/profile resolves $connection: a
 *  registry agent's descriptor comes from getConnectionFor (its SOURCE
 *  connection), everything else from the profile-keyed local pool. The
 *  getConnectionFor bridge is optional (older Desktop mains); without it the
 *  profile-scoped pool lookup is the best available answer.
 *
 *  Both branches are IPC round-trips into the main process with no timeout of
 *  their own (#93454) — a wedged main-process round-trip otherwise hangs
 *  pluginSocket's connect() forever instead of falling back to the polling
 *  fallback every consumer already has. Bound the same way store/gateway's
 *  openSecondary bounds the same *For/plain pair.
 *
 *  Exported for tests. */
export async function activeConnection(scope: PluginRequestScope = pluginRequestScope()): Promise<HermesConnection> {
  const getConnectionFor = window.hermesDesktop.getConnectionFor
  const { connectionId, profile } = scope

  if (connectionId && getConnectionFor) {
    return withTimeout(
      getConnectionFor({ connectionId, profile }),
      RECONNECT_ATTEMPT_TIMEOUT_MS,
      `Timed out connecting to profile "${profile}"`
    )
  }

  return withTimeout(
    window.hermesDesktop.getConnection(profile),
    RECONNECT_ATTEMPT_TIMEOUT_MS,
    `Timed out connecting to profile "${profile}"`
  )
}

/** Options for a plugin REST call — mirrors the app's own `hermesDesktop.api`
 *  shape, minus the path (which is namespace-derived). */
export interface PluginRestOptions {
  method?: string
  body?: unknown
  /** Single-file multipart upload (see HermesApiRequest.upload). */
  upload?: { filename: string; contentType?: string; bytes: ArrayBuffer }
  timeoutMs?: number
}

// Normalize `path` to a leading-slash suffix relative to `/api/plugins/<id>`.
// The namespace is the boundary — reject `..` so a relative segment can't
// normalize out into another plugin's API or a core route. Check the path
// portion only (before any query/hash).
function pluginPathSuffix(caller: string, path: string): string {
  const suffix = path.startsWith('/') ? path : `/${path}`

  if (suffix.split(/[?#]/, 1)[0].split('/').includes('..')) {
    throw new Error(`${caller}: illegal path traversal in "${path}"`)
  }

  return suffix
}

/** The plugin REST door. Every call is scoped BY CONSTRUCTION to the plugin's
 *  own backend namespace — `path` is relative to `/api/plugins/<pluginId>`
 *  ('/board' → `/api/plugins/kanban/board`), so a plugin can't address another
 *  plugin's API or a core route through it. It goes to the backend of the agent
 *  the plugin is used for (ENGINEERING.md § Plugin scoping), else the ambient
 *  profile like every desktop REST call. Broader reach (core endpoints, another
 *  namespace) is the future declared-capability seam; today the namespace IS
 *  the boundary. */
export async function pluginRest<T>(pluginId: string, path: string, opts: PluginRestOptions = {}): Promise<T> {
  if (!window.hermesDesktop?.api) {
    throw new Error('AECPilot desktop bridge unavailable')
  }

  const suffix = pluginPathSuffix('pluginRest', path)
  const owner = $pluginOwner?.get()

  return hermesApi<T>({
    path: `/api/plugins/${pluginId}${suffix}`,
    method: opts.method,
    body: opts.body,
    upload: opts.upload,
    timeoutMs: opts.timeoutMs,
    ...profileScoped(),
    ...(owner?.profile ? { profile: owner.profile } : {}),
    ...(owner?.connectionId ? { connectionId: owner.connectionId } : {})
  })
}

// EDIT [3]: pluginSocket is removed — it opened a WebSocket straight from the
// renderer for a plugin backend, and the core plugin catalogue is a non-goal
// (HX5). Its helpers (the dial target and the refusal cap) and the
// `pluginSocketPathFor` / `reconnectBackoffDelayMs` imports go with it: inside
// this file the removed function was their only caller.
