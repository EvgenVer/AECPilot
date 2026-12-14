/**
 * Vendored from Hermes Desktop — do not refactor. See donor/README.md.
 * Source:  apps/desktop/src/components/pane-shell/narrow-overlay-state.ts
 * Commit:  0d1146454c1f98757ec420f14ab480c29dc8367e (v1.0.3)
 * License: MIT — Copyright (c) 2025 Nous Research (LICENSE.donor)
 * Edits: none
 */
import { atom } from 'nanostores'

/** Transient visible overlay pane ids (including aliases and zone mates).
 * Docked/persisted open flags do not describe the narrow overlay. Ordered:
 * the revealed pane's ids first, its zone mates after, so `[...set][0]` names
 * the sheet on screen. */
export const $narrowOverlayPaneIds = atom<ReadonlySet<string>>(new Set())
