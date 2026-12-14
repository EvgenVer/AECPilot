/**
 * Vendored from Hermes Desktop — do not refactor. See donor/README.md.
 * Source:  apps/desktop/src/store/served-agent-refresh.ts
 * Commit:  0d1146454c1f98757ec420f14ab480c29dc8367e (v1.0.3)
 * License: MIT — Copyright (c) 2025 Nous Research (LICENSE.donor)
 * Edits: none
 */
import { LOCAL_CONNECTION_ID } from '@hermes/shared'

/**
 * A Webapp tab routes this gateway's agents on its cached served set, which predates an agent the
 * gateway adopted a moment ago: a dial on that answer is refused with "does not serve agent". Every
 * door a user gesture opens on this tab's own gateway (picking an agent, opening its row, the first
 * send) reads the set again before it dials. A background caller (a roster poll, a metrics read)
 * keeps the cache. No-op for another source, for a profile the set already serves, and outside the
 * Webapp; bounded, and a failed read leaves the cached set standing.
 */
export async function refreshServedAgent(
  connectionId: null | string,
  profile: string,
  spawnPriority: 'background' | 'foreground' = 'foreground'
): Promise<void> {
  const connection = (connectionId ?? '').trim()

  if (spawnPriority === 'background' || (connection && connection !== LOCAL_CONNECTION_ID)) {
    return
  }

  await window.hermesDesktop?.refreshServedProfile?.(profile).catch(() => undefined)
}
