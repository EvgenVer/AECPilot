/**
 * Vendored from Hermes Desktop — do not refactor. See donor/README.md.
 * Source:  apps/desktop/src/store/fresh-submission-ids.ts
 * Commit:  d8778557d325ba4ad5c7da02ec9717c7e7b72e66 (v1.1.2)
 * License: MIT — Copyright (c) 2025 Nous Research (LICENSE.donor)
 * Edits: none
 */
import { randomUuid } from '@hermes/shared'

// Submission ids minted for a NEW send in this window and not yet submitted. Nothing can be
// journaled under such an id, so its first submit skips the prepared-submission adoption read: an
// Electron IPC that otherwise held prompt.submit behind the optimistic render on every Enter. The
// mark is consumed by that first submit, so a retry that reuses the id (the restored draft, a
// queue re-admission) still adopts its retained entry.
const fresh = new Set<string>()

// Ids that never reach a submit (a slash command, a send held for a backend restart) must not
// accumulate; the oldest marks go first, and an evicted id only costs its one lookup.
const MAX_FRESH = 256

/** A new send's identity, marked fresh for its first submit. */
export function mintSubmissionId(): string {
  const id = randomUuid()
  fresh.add(id)

  if (fresh.size > MAX_FRESH) {
    fresh.delete(fresh.values().next().value!)
  }

  return id
}

/** True once for an id `mintSubmissionId` made and no submit has used yet; consumes the mark. */
export function takeFreshSubmissionId(id: string): boolean {
  return fresh.delete(id)
}
