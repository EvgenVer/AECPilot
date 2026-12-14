/**
 * Vendored from Hermes Desktop — do not refactor. See donor/README.md.
 * Source:  apps/desktop/src/components/assistant-ui/thread/use-delayed-loading.ts
 * Commit:  0d1146454c1f98757ec420f14ab480c29dc8367e (v1.0.3)
 * License: MIT — Copyright (c) 2025 Nous Research (LICENSE.donor)
 * Edits: none
 */
import { useEffect, useState } from 'react'

/** How long a chat switch may stay silent before a loader is worth painting.
 *  Warm/cached switches finish inside this window; a spinner that flashes for
 *  one frame reads as a glitch, not as progress (HADESK-620). */
export const SESSION_LOADING_DELAY_MS = 150

/** True only once `active` has held for `delayMs`.
 *
 *  A fast switch clears `active` before the timer fires and never paints the
 *  loader. Dropping `active` also resets the reveal, so the next switch starts
 *  its own quiet window instead of inheriting the previous reveal. */
export function useDelayedLoading(active: boolean, delayMs: number = SESSION_LOADING_DELAY_MS): boolean {
  const [revealed, setRevealed] = useState(false)

  useEffect(() => {
    setRevealed(false)

    if (!active) {
      return
    }

    const timer = window.setTimeout(() => setRevealed(true), delayMs)

    return () => window.clearTimeout(timer)
  }, [active, delayMs])

  return active && revealed
}
