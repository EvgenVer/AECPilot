/**
 * Vendored from Hermes Desktop — do not refactor. See donor/README.md.
 * Source:  apps/desktop/src/app/chat/composer/escape-halts-turn.ts
 * Commit:  0d1146454c1f98757ec420f14ab480c29dc8367e (v1.0.3)
 * License: MIT — Copyright (c) 2025 Nous Research (LICENSE.donor)
 * Edits: none
 */
import type { VoiceStatus } from './types'

/**
 * Escape halts the running turn only when no dictation owns the key and the turn is not parked
 * waiting on the user. Kept outside `ChatBar` so both the editor handler and the global handler
 * share one branch and the function's complexity budget stays flat.
 */
export function escapeHaltsTurn(awaitingInput: boolean, busy: boolean, voiceStatus: VoiceStatus): boolean {
  return busy && !awaitingInput && voiceStatus === 'idle'
}
