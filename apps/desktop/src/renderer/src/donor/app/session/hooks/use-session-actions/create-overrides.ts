/**
 * Vendored from Hermes Desktop — do not refactor. See donor/README.md.
 * Source:  apps/desktop/src/app/session/hooks/use-session-actions/create-overrides.ts
 * Commit:  d8778557d325ba4ad5c7da02ec9717c7e7b72e66 (v1.1.2)
 * License: MIT — Copyright (c) 2025 Nous Research (LICENSE.donor)
 * Edits: none
 */
export interface SessionCreateOverrides {
  /** Renderer-only handoff, fired at the stored-id assignment before navigation. */
  onComposerScopeAssigned?: (scope: string) => void
  /** Fired once the created runtime has its state slice, before the view moves onto it. */
  onRuntimeCreated?: (runtimeId: string, storedSessionId: string | null) => void
  /** Takes the view publication (route, selection, active runtime) to run later, after the
   *  caller's own first request is on the wire. The caller runs exactly one of the two on every
   *  path: `publish` (false when the user has left for another chat meanwhile: it abandoned
   *  instead) or, when the caller itself aborts, `abandon`. */
  holdViewPublish?: (publish: () => boolean, abandon: () => void) => void
  /** The chat of a voice call the live voice answers itself: the user's first words to it. */
  voiceChat?: string
}

export type CreateBackendSessionForSend = (
  preview?: string | null,
  createOverrides?: SessionCreateOverrides
) => Promise<string | null>
