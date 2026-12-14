/**
 * Vendored from Hermes Desktop — do not refactor. See donor/README.md.
 * Source:  apps/desktop/src/app/settings/page-search-focus.ts
 * Commit:  0d1146454c1f98757ec420f14ab480c29dc8367e (v1.0.3)
 * License: MIT — Copyright (c) 2025 Nous Research (LICENSE.donor)
 * Edits: none
 */
/** The slot every page-level Settings search field carries, so ⌘F can find the one on screen. */
export const SETTINGS_PAGE_SEARCH_SLOT = 'settings-page-search'

/**
 * Focus the page-level search field and select what it holds. Returns whether
 * this Settings page has one: pages without it hand ⌘F to the settings palette
 * instead of silently doing nothing.
 */
export function focusSettingsPageSearch(): boolean {
  const input = document.querySelector<HTMLInputElement>(`[data-slot="${SETTINGS_PAGE_SEARCH_SLOT}"] input`)

  if (!input) {
    return false
  }

  input.focus()
  input.select()

  return true
}
