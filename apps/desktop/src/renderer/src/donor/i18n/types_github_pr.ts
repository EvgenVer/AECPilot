/**
 * Vendored from Hermes Desktop — do not refactor. See donor/README.md.
 * Source:  apps/desktop/src/i18n/types_github_pr.ts
 * Commit:  0d1146454c1f98757ec420f14ab480c29dc8367e (v1.0.3)
 * License: MIT — Copyright (c) 2025 Nous Research (LICENSE.donor)
 * Edits: none
 */
/** Chat GitHub pull-request links and their hover card. */
export interface GithubPrLinkCopy {
  /** Short state labels: quiet text beside a shortened `PR #N` link, and the card's status pill. */
  stateMerged: string
  stateOpen: string
  stateDraft: string
  stateClosed: string
  /** Accessible name of the branch glyph that leads the card's `head → base` row. */
  branch: string
  /** Accessible name of the lock beside a private repository. */
  privateRepo: string
}
