/**
 * Vendored from Hermes Desktop — do not refactor. See donor/README.md.
 * Source:  apps/shared/src/portal-shell-flag.ts
 * Commit:  0d1146454c1f98757ec420f14ab480c29dc8367e (v1.0.3)
 * License: MIT — Copyright (c) 2025 Nous Research (LICENSE.donor)
 * Edits: none
 */
/**
 * Release kill switch for the redesigned (Portal) desktop shell.
 *
 * Flip this single constant to `false` to ship a patch from `main` without the
 * redesign: both Electron main (window chrome, titlebar height, traffic lights)
 * and the renderer default to classic, ignore persisted opt-in values, and hide
 * the Settings toggle and its search entry from users.
 *
 * Developers can still preview the redesign locally with `?shell=redesign`.
 */
export const PORTAL_SHELL_RELEASE_ENABLED: boolean = true
