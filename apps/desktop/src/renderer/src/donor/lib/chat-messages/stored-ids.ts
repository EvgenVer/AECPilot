/**
 * Vendored from Hermes Desktop — do not refactor. See donor/README.md.
 * Source:  apps/desktop/src/lib/chat-messages/stored-ids.ts
 * Commit:  d8778557d325ba4ad5c7da02ec9717c7e7b72e66 (v1.1.2)
 * License: MIT — Copyright (c) 2025 Nous Research (LICENSE.donor)
 * Edits: none
 */
import type { SessionMessage } from '@/types/hermes'

// Gateway resume names the physical row `row_id`; REST sends a numeric `id`.
export const storedRowId = (message: SessionMessage) =>
  message.row_id ?? (typeof message.id === 'number' ? message.id : undefined)

// Compaction can leave two visible rows with one logical uid. Prefer the physical
// row when available, and keep the renderer id synthetic for rewind.
export function storedRendererId(message: SessionMessage, kind: string): string | undefined {
  const row = storedRowId(message)

  if (row !== undefined) {
    return `history-synthetic-${kind}-row-${row}`
  }

  // Thread signatures use colons, tabs and newlines as separators.
  const uid = message.message_uid

  return typeof uid === 'string' && uid ? `history-synthetic-${kind}-uid-${encodeURIComponent(uid)}` : undefined
}
