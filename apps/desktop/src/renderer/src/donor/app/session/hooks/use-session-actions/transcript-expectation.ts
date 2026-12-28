/**
 * Vendored from Hermes Desktop — do not refactor. See donor/README.md.
 * Source:  apps/desktop/src/app/session/hooks/use-session-actions/transcript-expectation.ts
 * Commit:  d8778557d325ba4ad5c7da02ec9717c7e7b72e66 (v1.1.2)
 * License: MIT — Copyright (c) 2025 Nous Research (LICENSE.donor)
 * Edits: none
 */
import type { SessionInfo } from '@/types/hermes'

/** Does this stored row vouch that opening it must paint history?
 *
 *  Its message count does, except on a row a `/new` reset ended: a local chat's
 *  reset moves the conversation to a fresh segment that keeps the same id, so
 *  the count belongs to the closed segment no resume or transcript read serves.
 *  Trusting it held the loader and latched "Couldn't load this chat" on an empty,
 *  perfectly usable chat. The resume reply's own count still guards that open. */
export function sessionShouldHaveTranscript(session: SessionInfo | undefined): boolean {
  return (session?.message_count ?? 0) > 0 && session?.end_reason !== 'session_reset'
}
