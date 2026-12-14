/**
 * Vendored from Hermes Desktop — do not refactor. See donor/README.md.
 * Source:  apps/desktop/src/i18n/types_inbox.ts
 * Commit:  0d1146454c1f98757ec420f14ab480c29dc8367e (v1.0.3)
 * License: MIT — Copyright (c) 2025 Nous Research (LICENSE.donor)
 * Edits: none
 */
/** Inbox page: finished scheduled-job results, plus their new-result alerts. */
export interface InboxCopy {
  title: string
  /** Badge aria-label on the sidebar row. */
  unreadCount: (count: number) => string
  loading: string
  /** First list failed; shown above a Retry button. */
  loadFailed: string
  emptyTitle: string
  emptyDesc: string
  /** Chip on a run the scheduler is still executing. */
  running: string
  unread: string
  /** Stand-in when a run finished without response text. */
  noPreview: string
  refresh: string
  refreshing: string
  markReadFailed: string
  /** Alert title when several results landed at once. */
  newResultsTitle: (count: number) => string
  newResultsBody: string
}
