/**
 * Vendored from Hermes Desktop — do not refactor. See donor/README.md.
 * Source:  apps/desktop/src/store/pinned-session-hints.ts
 * Commit:  0d1146454c1f98757ec420f14ab480c29dc8367e (v1.0.3)
 * License: MIT — Copyright (c) 2025 Nous Research (LICENSE.donor)
 * Edits: none
 */
import { ambientOwnerConnectionId } from '@/api/client'
import { activeGatewayConnectionId } from '@/store/gateway'
import { $pinnedSessionIds } from '@/store/pinned-sessions'
import { $connection } from '@/store/session'

function normalizePinConnectionId(id: null | string | undefined): string {
  return !id || id === 'local' ? 'local' : id.trim()
}

/** Return local `$pinnedSessionIds` hints only when `$connection` descriptor scope,
 *  the active gateway socket, and `targetConnectionId` all agree on the same owner.
 *  Omits hints whenever the descriptor is null (e.g. reconnect retaining prior storage
 *  scope) or points at another gateway so pin IDs never cross-leak. */
export function scopedPinnedIdsForConnection(targetConnectionId: null | string): string[] {
  const descriptor = $connection.get()

  if (!descriptor) {
    return []
  }

  const activeSocket = normalizePinConnectionId(activeGatewayConnectionId())
  const descriptorOwner = normalizePinConnectionId(
    descriptor.connectionId?.trim() ||
      (descriptor.mode === 'remote' ? descriptor.baseUrl : ambientOwnerConnectionId())
  )

  if (descriptorOwner !== activeSocket || normalizePinConnectionId(targetConnectionId) !== descriptorOwner) {
    return []
  }

  const raw = $pinnedSessionIds.get()

  return Array.isArray(raw) ? Array.from(new Set(raw.filter(id => typeof id === 'string' && id.trim()))) : []
}
