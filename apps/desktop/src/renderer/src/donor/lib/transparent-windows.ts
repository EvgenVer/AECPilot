/**
 * Vendored from Hermes Desktop — do not refactor. See donor/README.md.
 * Source:  apps/desktop/src/lib/transparent-windows.ts
 * Commit:  0d1146454c1f98757ec420f14ab480c29dc8367e (v1.0.3)
 * License: MIT — Copyright (c) 2025 Nous Research (LICENSE.donor)
 * Edits: none
 */
// The `?win=` kinds whose Electron window is `transparent: true` and so paints
// nothing but its own surface over the user's desktop. `secondary` (a session
// window) and `browser` are ordinary opaque windows and are deliberately not
// in here. index.html's pre-paint script skips exactly this list — keep the
// two in step. No imports: the renderer entry reads it before the app loads.
export const TRANSPARENT_WINDOWS = new Set(['hud', 'overlay', 'quick', 'wake'])

export function isTransparentWindow(search = window.location.search): boolean {
  const win = new URLSearchParams(search).get('win')

  return Boolean(win && TRANSPARENT_WINDOWS.has(win))
}
