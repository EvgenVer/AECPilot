/**
 * Vendored from Hermes Desktop — do not refactor. See donor/README.md.
 * Source:  apps/desktop/src/plugins/hermes-bots/bots-pane-host.ts
 * Commit:  0d1146454c1f98757ec420f14ab480c29dc8367e (v1.0.3)
 * License: MIT — Copyright (c) 2025 Nous Research (LICENSE.donor)
 * Edits: none
 */
import { atom } from 'nanostores'

/** Whether the shell shows Bots as a sidebar pane. The app sets it (the redesign's Agents page
 *  hosts Bots instead); it is this bundled plugin's private seam, not plugin SDK surface. */
export const $botsPaneHosted = atom(true)
