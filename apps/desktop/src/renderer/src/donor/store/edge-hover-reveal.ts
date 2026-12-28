/**
 * Vendored from Hermes Desktop — do not refactor. See donor/README.md.
 * Source:  apps/desktop/src/store/edge-hover-reveal.ts
 * Commit:  d8778557d325ba4ad5c7da02ec9717c7e7b72e66 (v1.1.2)
 * License: MIT — Copyright (c) 2025 Nous Research (LICENSE.donor)
 * Edits: none
 */
/**
 * Whether resting the pointer on a window edge reveals a hidden pane.
 *
 * On by default: the narrow-viewport overlays have always opened from an edge
 * hover. Off keeps a collapsed sidebar / files pane closed until an explicit
 * control (⌘B / ⌘G, the titlebar toggle) opens it, so crossing the window edge
 * on the way to another app does not yank a pane over the chat.
 */

import { Codecs, persistentAtom } from '@/lib/persisted'

const KEY = 'hermes.desktop.edgeHoverReveal.v1'

export const $edgeHoverReveal = persistentAtom(KEY, true, Codecs.bool)

export function setEdgeHoverReveal(enabled: boolean): void {
  $edgeHoverReveal.set(enabled)
}
