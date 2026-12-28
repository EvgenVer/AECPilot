/**
 * Vendored from Hermes Desktop — do not refactor. See donor/README.md.
 * Source:  apps/desktop/src/i18n/types_version_history.ts
 * Commit:  d8778557d325ba4ad5c7da02ec9717c7e7b72e66 (v1.1.2)
 * License: MIT — Copyright (c) 2025 Nous Research (LICENSE.donor)
 * Edits: none
 */
/** A file's saved versions: compare one with the file on disk, then restore it (`preview.versionHistory`). */
export interface VersionHistoryTranslations {
  title: string
  previewFile: string
  loading: string
  loadFailed: (reason: string) => string
  retry: string
  emptyTitle: string
  emptyBody: string
  disabledTitle: string
  disabledBody: string
  openSettings: string
  unsupportedTitle: string
  unsupportedBody: string
  noSessionTitle: string
  noSessionBody: string
  sandboxTitle: string
  sandboxBody: string
  current: string
  beforeEdit: string
  beforeCommand: (command: string) => string
  beforeRestore: string
  changes: string
  changesHint: string
  same: string
  unavailable: string
  restore: string
  restoring: string
  confirmTitle: (name: string) => string
  confirmBody: (when: string) => string
  restored: (when: string) => string
  conflict: string
  restoreFailed: (reason: string) => string
  unsaved: string
}
