/**
 * Vendored from Hermes Desktop — do not refactor. See donor/README.md.
 * Source:  apps/desktop/src/i18n/types_linear_issue.ts
 * Commit:  0d1146454c1f98757ec420f14ab480c29dc8367e (v1.0.3)
 * License: MIT — Copyright (c) 2025 Nous Research (LICENSE.donor)
 * Edits: none
 */
/** Chat Linear issue links and their hover card. */
export interface LinearIssueLinkCopy {
  /** Fallback workflow-state names, by Linear state type, when the issue's own state has no name. */
  stateTriage: string
  stateBacklog: string
  stateUnstarted: string
  stateStarted: string
  stateCompleted: string
  stateCanceled: string
  /** Priority names, by Linear priority (1 urgent … 4 low); priority 0 shows nothing. */
  priorityUrgent: string
  priorityHigh: string
  priorityMedium: string
  priorityLow: string
  /** Accessible name of the glyph that leads the card's priority. */
  priority: string
  /** Accessible name of the glyph that leads the card's assignee. */
  assignee: string
  /** Accessible name of the card's label tags. */
  labels: string
}
