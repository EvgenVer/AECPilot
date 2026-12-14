/**
 * Vendored from Hermes Desktop — do not refactor. See donor/README.md.
 * Source:  apps/desktop/src/store/statusbar-strip.ts
 * Commit:  0d1146454c1f98757ec420f14ab480c29dc8367e (v1.0.3)
 * License: MIT — Copyright (c) 2025 Nous Research (LICENSE.donor)
 * Edits: none
 */
import { computed } from 'nanostores'

import { $portalShell } from './shell-variant'

// A leaf of its own (not statusbar-prefs, whose mode store reads the window at import), so the
// keybind store can declare the statusbar toggle's availability without loading window state.

/** Whether this window's shell has a statusbar strip at all. The redesign has none: its rail and
 *  System popover carry the bar's items. Every way to toggle the bar (⌘⇧S, ⌘K, menus) offers it
 *  only here, so an invisible toggle can never hide the classic bar for a later rollback. */
export const $statusbarStripAvailable = computed($portalShell, portal => !portal)

/** Whether this window's shell has the sidebar's profile rail. The redesign lists agents in its
 *  sidebar instead, so every way to toggle the rail is offered only in classic. */
export const $profileRailAvailable = computed($portalShell, portal => !portal)
