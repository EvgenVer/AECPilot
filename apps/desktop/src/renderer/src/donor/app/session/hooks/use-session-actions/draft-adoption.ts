/**
 * Vendored from Hermes Desktop — do not refactor. See donor/README.md.
 * Source:  apps/desktop/src/app/session/hooks/use-session-actions/draft-adoption.ts
 * Commit:  0d1146454c1f98757ec420f14ab480c29dc8367e (v1.0.3)
 * License: MIT — Copyright (c) 2025 Nous Research (LICENSE.donor)
 * Edits: none
 */
import { adoptDraftToolPanel } from '@/app/redesign/chat-tool-panel'
import { announceNewSessionDraftKey } from '@/store/composer'
import { adoptDraftPreviewTabs } from '@/store/preview'

/** A new chat takes over what its pre-session draft gathered, once the create returns its stored id. */
export function adoptNewSessionDraft(stored: string): void {
  // Anything still parked under the pre-session draft bucket belongs to this chat now (#114122); the
  // composer moves it on scope swap.
  announceNewSessionDraftKey(stored)
  // The draft's preview tabs follow it the same way (#73890).
  adoptDraftPreviewTabs(stored)
  // ...and so does the tool panel it opened (redesign).
  adoptDraftToolPanel(stored)
}
