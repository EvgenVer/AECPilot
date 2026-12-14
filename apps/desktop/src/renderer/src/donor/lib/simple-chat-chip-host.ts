/**
 * Vendored from Hermes Desktop — do not refactor. See donor/README.md.
 * Source:  apps/desktop/src/lib/simple-chat-chip-host.ts
 * Commit:  0d1146454c1f98757ec420f14ab480c29dc8367e (v1.0.3)
 * License: MIT — Copyright (c) 2025 Nous Research (LICENSE.donor)
 * Edits: none
 */
/** The DOM id of the Simple-mode band slot a zone's chat chip portals into.
 *  Keyed by layout group: each split zone owns exactly one band. */
export function simpleChatChipHostId(groupId: string): string {
  return `portal-simple-chip-host-${groupId}`
}

export const SIMPLE_CHAT_CHIP_HOST_SLOT = 'portal-simple-chip-host'
