/**
 * Vendored from Hermes Desktop — do not refactor. See donor/README.md.
 * Source:  apps/desktop/src/store/chat-agent-chip.ts
 * Commit:  0d1146454c1f98757ec420f14ab480c29dc8367e (v1.0.3)
 * License: MIT — Copyright (c) 2025 Nous Research (LICENSE.donor)
 * Edits: none
 */
import { Codecs, persistentAtom } from '@/lib/persisted'

/** Whether the chat stage's floating agent chip shows just its orb. One
 *  global preference: the chip is the same control on every chat surface
 *  (primary and split tiles), so hiding the name once hides it everywhere. */
export const $chatAgentChipCompact = persistentAtom(
  'hermes.desktop.chatAgentChipCompact.v1',
  false,
  Codecs.bool
)
