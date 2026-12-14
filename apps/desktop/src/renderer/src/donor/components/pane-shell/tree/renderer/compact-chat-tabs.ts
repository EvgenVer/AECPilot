/**
 * Vendored from Hermes Desktop — do not refactor. See donor/README.md.
 * Source:  apps/desktop/src/components/pane-shell/tree/renderer/compact-chat-tabs.ts
 * Commit:  0d1146454c1f98757ec420f14ab480c29dc8367e (v1.0.3)
 * License: MIT — Copyright (c) 2025 Nous Research (LICENSE.donor)
 * Edits: none
 */
import { useStore } from '@nanostores/react'

import { useTouchTitlebar } from '@/app/shell/use-touch-titlebar'
import { matchesQuery } from '@/hooks/use-media-query'
import { hostHas } from '@/lib/host-capabilities'
import { TOUCH_POINTER_QUERY } from '@/lib/touch-interaction'

import { $narrowViewport } from '../store'

/** A narrow touch window swaps a chat zone's tab strip for the compact picker.
 *  The identity chip belongs in that picker's place: no tab face is rendered
 *  there, so the chip must stay visible instead of being merged into a tab. */
export function useCompactChatTabs(): boolean {
  const touchTitlebar = useTouchTitlebar()
  const narrow = useStore($narrowViewport)

  return touchTitlebar && narrow
}

/** The same answer outside React (menu construction, event-time reads). */
export function compactChatTabsNow(): boolean {
  return hostHas('touchSizedControls') && matchesQuery(TOUCH_POINTER_QUERY) && $narrowViewport.get()
}
