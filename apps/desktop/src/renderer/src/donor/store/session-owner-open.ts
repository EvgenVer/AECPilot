/**
 * Vendored from Hermes Desktop — do not refactor. See donor/README.md.
 * Source:  apps/desktop/src/store/session-owner-open.ts
 * Commit:  0d1146454c1f98757ec420f14ab480c29dc8367e (v1.0.3)
 * License: MIT — Copyright (c) 2025 Nous Research (LICENSE.donor)
 * Edits: none
 */
import { translateNow } from '@/i18n'
import { notify } from '@/store/notifications'

import type { SessionProfileRoute } from './session-request-router'
import { sessionOwnerOpenable } from './session-states'

/** The user's open of a chat: `sessionOwnerOpenable`, telling them why when it refuses. */
export function canOpenSessionOwner(storedSessionId: string, owner?: SessionProfileRoute): boolean {
  if (sessionOwnerOpenable(storedSessionId, owner)) {
    return true
  }

  notify({
    kind: 'error',
    title: translateNow('desktop.sessionOwnerConflictTitle'),
    message: translateNow('desktop.sessionOwnerConflictBody')
  })

  return false
}
