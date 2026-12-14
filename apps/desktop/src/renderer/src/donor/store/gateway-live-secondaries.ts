/**
 * Vendored from Hermes Desktop — do not refactor. See donor/README.md.
 * Source:  apps/desktop/src/store/gateway-live-secondaries.ts
 * Commit:  0d1146454c1f98757ec420f14ab480c29dc8367e (v1.0.3)
 * License: MIT — Copyright (c) 2025 Nous Research (LICENSE.donor)
 * Edits: none
 */
import { gatewayState } from '@/store/gateway-registry-state'
import { isOpen } from '@/store/gateway-socket-entry'

/**
 * Registry connections currently served by a live (open-socket) secondary.
 * Used by the reconnect path when the restarted primary's own registry
 * identity is unknown: Bot runtimes owned by these connections are provably
 * NOT the restarted backend and keep their bindings; everything else re-resumes.
 */
export function liveSecondaryConnectionIds(): Set<string> {
  return new Set(
    [...gatewayState().secondaries.values()].filter(e => e.connectionId && isOpen(e.gateway)).map(e => e.connectionId!)
  )
}

/** Open secondary gateway scopes (`entry.scope`) spared when the primary socket reconciles. */
export function liveSecondaryGatewayScopes(): Set<string> {
  return new Set([...gatewayState().secondaries.values()].filter(e => isOpen(e.gateway)).map(e => e.scope))
}
