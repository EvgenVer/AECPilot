/**
 * Vendored from Hermes Desktop — do not refactor. See donor/README.md.
 * Source:  apps/desktop/src/i18n/en_plugin_update_all.ts
 * Commit:  0d1146454c1f98757ec420f14ab480c29dc8367e (v1.0.3)
 * License: MIT — Copyright (c) 2025 Nous Research (LICENSE.donor)
 * Edits: none
 */
import type { PluginUpdateAllTranslations } from './types_plugin_update'

/** Plugins tab: "Update all" and the auto-update switch. */
export const enPluginUpdateAll: PluginUpdateAllTranslations = {
  updateAll: 'Update all',
  updatingAll: 'Updating…',
  updateAllTip: 'Check every installed plugin and apply the updates that need no review',
  updateAllDone: (updated: number, review: number, failed: number) =>
    `Updated ${updated}` + (review ? `, ${review} need review` : '') + (failed ? `, ${failed} failed` : ''),
  updateAllNone: 'All plugins are up to date',
  updateAllFailed: 'Could not update plugins',
  checkForUpdates: 'Check for updates',
  checkingForUpdates: 'Checking…',
  updatesAvailable: (count: number) => `${count} plugin update${count === 1 ? '' : 's'} available`,
  checkFailed: 'Could not check for updates',
  checkUnsupported: 'This backend cannot check for plugin updates. Update Hermes to enable it',
  autoUpdate: 'Auto-update',
  autoUpdateTip: (hours: number) =>
    `Apply plugin updates automatically when the gateway checks (every ${hours} h). Updated code loads in new sessions.`,
  autoUpdateFailed: 'Could not change plugin auto-update'
}
