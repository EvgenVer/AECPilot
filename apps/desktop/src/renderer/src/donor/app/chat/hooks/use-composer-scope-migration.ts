/**
 * Vendored from Hermes Desktop — do not refactor. See donor/README.md.
 * Source:  apps/desktop/src/app/chat/hooks/use-composer-scope-migration.ts
 * Commit:  0d1146454c1f98757ec420f14ab480c29dc8367e (v1.0.3)
 * License: MIT — Copyright (c) 2025 Nous Research (LICENSE.donor)
 * Edits: none
 */
import { useEffect } from 'react'

import { migrateSessionDraft } from '@/store/composer'
import { migrateQueuedPrompts } from '@/store/composer-queue'
import { shouldMigrateComposerScope } from '@/store/session'
import type { SessionInfo } from '@/types/hermes'

/**
 * Move a draft and its queued prompts onto the durable lineage key when
 * auto-compression rotates a session's tip id.
 *
 * ONLY same-conversation rekeys (tip → root). The route-driven queue key can
 * flip to Session B a frame before the store selection leaves Session A;
 * migrating on bare inequality would re-home A's queued prompts onto B and
 * auto-drain them into the wrong chat.
 */
export function useComposerScopeMigration(
  selectedSessionId: null | string,
  queueSessionKey: null | string,
  sessions: readonly SessionInfo[]
): void {
  useEffect(() => {
    if (!shouldMigrateComposerScope(selectedSessionId, queueSessionKey, sessions)) {
      return
    }

    migrateSessionDraft(selectedSessionId, queueSessionKey)
    migrateQueuedPrompts(selectedSessionId, queueSessionKey)
  }, [queueSessionKey, selectedSessionId, sessions])
}
