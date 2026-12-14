/**
 * Vendored from Hermes Desktop — do not refactor. See donor/README.md.
 * Source:  apps/desktop/src/app/session/hooks/use-session-actions/tile-workspace-scope.ts
 * Commit:  0d1146454c1f98757ec420f14ab480c29dc8367e (v1.0.3)
 * License: MIT — Copyright (c) 2025 Nous Research (LICENSE.donor)
 * Edits: none
 */
import type { SessionOwnerRoute } from '@/store/session-request-router'
import type { SessionTileWorkspaceScope } from '@/store/session-states'

/** Build a tile's workspace scope: the caller's own, plus the legacy profile, plus the exact route
 *  that created it. Without an explicit scope route the create's route is kept, so a secondary or
 *  remote agent's tab still pins its owning backend for the tile's lifetime (forkBranch does the
 *  same for branch children). */
export function tileWorkspaceScope(
  scope: SessionTileWorkspaceScope | undefined,
  route: SessionOwnerRoute | null,
  profile?: string
): SessionTileWorkspaceScope {
  const ownerRoute = scope?.ownerRoute ?? route ?? undefined

  return {
    ...(scope ?? { workspaceMode: 'sessions' }),
    ...(profile ? { ownerProfile: profile } : {}),
    ...(ownerRoute ? { ownerRoute } : {})
  }
}
