/**
 * Vendored from Hermes Desktop — do not refactor. See donor/README.md.
 * Source:  apps/desktop/src/i18n/types_update_wait.ts
 * Commit:  0d1146454c1f98757ec420f14ab480c29dc8367e (v1.0.3)
 * License: MIT — Copyright (c) 2025 Nous Research (LICENSE.donor)
 * Edits: none
 */
/** Backend update pre-flight and active-work wait copy. */
export interface UpdateWaitCopy {
  preflightHeading: (count: number) => string
  preflightBody: string
  preflightErrorHeading: string
  retryCheck: string
  updateWhenIdle: string
  waitingTitle: string
  waitingBody: string
  waitingCountdown: (remaining: string) => string
  waitingForAnswer: string
  openChat: string
  continueInBackground: string
  cancelUpdate: string
  cancelling: string
  cancelUnavailable: string
  forceAction: string
  forceConfirmTitle: string
  forceConfirmBody: (count: number) => string
  forceConfirmAction: string
  forcing: string
  keepWaiting: string
  pillHint: (count: number) => string
  pillTooltip: (count: number) => string
  kindChat: string
  kindRoutine: string
  kindSubagent: string
  kindProcess: string
  kindWork: string
}
