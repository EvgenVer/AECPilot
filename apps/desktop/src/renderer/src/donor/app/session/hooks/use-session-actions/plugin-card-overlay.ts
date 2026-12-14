/**
 * Vendored from Hermes Desktop — do not refactor. See donor/README.md.
 * Source:  apps/desktop/src/app/session/hooks/use-session-actions/plugin-card-overlay.ts
 * Commit:  0d1146454c1f98757ec420f14ab480c29dc8367e (v1.0.3)
 * License: MIT — Copyright (c) 2025 Nous Research (LICENSE.donor)
 * Edits: none
 */
import type { ChatMessage } from '@/lib/chat-messages'

/** A history page is authoritative for an immutable card already received live. */
export function withoutStoredPluginCards(stored: ChatMessage[], live: ChatMessage[]): ChatMessage[] {
  const storedCards = new Set(
    stored.flatMap(message =>
      message.pluginCard ? [JSON.stringify([message.pluginCard.pluginId, message.pluginCard.cardId])] : []
    )
  )

  return live.filter(
    message =>
      !message.pluginCard || !storedCards.has(JSON.stringify([message.pluginCard.pluginId, message.pluginCard.cardId]))
  )
}
