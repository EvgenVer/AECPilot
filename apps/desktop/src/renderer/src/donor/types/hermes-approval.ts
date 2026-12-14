/**
 * Vendored from Hermes Desktop — do not refactor. See donor/README.md.
 * Source:  apps/desktop/src/types/hermes-approval.ts
 * Commit:  0d1146454c1f98757ec420f14ab480c29dc8367e (v1.0.3)
 * License: MIT — Copyright (c) 2025 Nous Research (LICENSE.donor)
 * Edits: none
 */
// `ApprovalRequestParams` (tui_gateway/contracts/server_requests.py): the fields that make an approval a
// sandbox's folder (`access`) or site (`network`) card. Absent, or `kind: 'command'`, is a command approval.
export interface ApprovalKindFields {
  kind?: 'command' | 'access' | 'network'
  path?: string
  access?: 'read' | 'read_write'
  host?: string
  label?: string
  risk?: string
}
