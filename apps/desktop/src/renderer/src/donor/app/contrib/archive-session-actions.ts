/**
 * Vendored from Hermes Desktop — do not refactor. See donor/README.md.
 * Source:  apps/desktop/src/app/contrib/archive-session-actions.ts
 * Commit:  d8778557d325ba4ad5c7da02ec9717c7e7b72e66 (v1.1.2)
 * License: MIT — Copyright (c) 2025 Nous Research (LICENSE.donor)
 * Edits: none
 */
import { type ArchiveRestore, undoLastArchive } from '@/store/archive-undo'
import { $focusedStoredSessionId } from '@/store/session-focus'

/**
 * The two archive chords share one source: archive the chat in FRONT, or put
 * the newest archived chat back through the ordinary unarchive path (⌘Z outside
 * text fields). Kept out of the wiring factory so its size stays readable.
 */
export function archiveSessionActions(
  archiveSession: (storedSessionId: string) => unknown,
  unarchiveSession: ArchiveRestore
) {
  return {
    archiveSelectedSession: () => {
      const sessionId = $focusedStoredSessionId.get()

      if (sessionId) {
        void archiveSession(sessionId)
      }
    },
    undoArchivedSession: () => {
      undoLastArchive(unarchiveSession)
    }
  }
}
