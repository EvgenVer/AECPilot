/**
 * Vendored from Hermes Desktop — do not refactor. See donor/README.md.
 * Source:  apps/desktop/src/app/session/hooks/use-session-actions/listed-by-gateway.ts
 * Commit:  d8778557d325ba4ad5c7da02ec9717c7e7b72e66 (v1.1.2)
 * License: MIT — Copyright (c) 2025 Nous Research (LICENSE.donor)
 * Edits: none
 */
import { isSidebarSnapshotRow } from '@/store/sidebar-snapshot'

import { resolveStoredSession } from './utils'

/** Whether a gateway lists the chat. A row kept from the last launch only says one did then. A
 *  lookup that fails is inconclusive, and counts as not listed. */
export async function listedByGateway(storedSessionId: string): Promise<boolean> {
  const row = await resolveStoredSession(storedSessionId).catch(() => undefined)

  return Boolean(row && !isSidebarSnapshotRow(row))
}
