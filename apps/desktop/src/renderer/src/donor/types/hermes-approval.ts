/**
 * Vendored from Hermes Desktop — do not refactor. See donor/README.md.
 * Source:  apps/desktop/src/types/hermes-approval.ts
 * Commit:  d8778557d325ba4ad5c7da02ec9717c7e7b72e66 (v1.1.2)
 * License: MIT — Copyright (c) 2025 Nous Research (LICENSE.donor)
 * Edits: none
 */
// `ApprovalRequestParams` (tui_gateway/contracts/server_requests.py): the fields that make an approval a
// sandbox's folder (`access`) or site (`network`) card, or a new scheduled job (`schedule`). Absent, or
// `kind: 'command'`, is a command approval.
export interface ApprovalKindFields {
  kind?: 'command' | 'access' | 'network' | 'schedule' | 'schedule_edit'
  path?: string
  access?: 'read' | 'read_write'
  host?: string
  label?: string
  risk?: string
}
