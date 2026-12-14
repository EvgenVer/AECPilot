/**
 * Vendored from Hermes Desktop — do not refactor. See donor/README.md.
 * Source:  apps/desktop/src/i18n/de_plugin_update_all.ts
 * Commit:  0d1146454c1f98757ec420f14ab480c29dc8367e (v1.0.3)
 * License: MIT — Copyright (c) 2025 Nous Research (LICENSE.donor)
 * Edits: none
 */
import type { PluginUpdateAllTranslations } from './types_plugin_update'

/** Plugins tab: "Update all" and the auto-update switch. */
export const dePluginUpdateAll: PluginUpdateAllTranslations = {
  updateAll: 'Alle aktualisieren',
  updatingAll: 'Wird aktualisiert…',
  updateAllTip: 'Alle installierten Plugins prüfen und Updates anwenden, die keine Prüfung brauchen',
  updateAllDone: (updated: number, review: number, failed: number) =>
    `${updated} aktualisiert` + (review ? `, ${review} zu prüfen` : '') + (failed ? `, ${failed} fehlgeschlagen` : ''),
  updateAllNone: 'Alle Plugins sind aktuell',
  updateAllFailed: 'Plugins konnten nicht aktualisiert werden',
  checkForUpdates: 'Nach Updates suchen',
  checkingForUpdates: 'Wird geprüft…',
  updatesAvailable: (count: number) => `${count} Plugin-Update${count === 1 ? '' : 's'} verfügbar`,
  checkFailed: 'Updates konnten nicht geprüft werden',
  checkUnsupported: 'Dieses Backend kann nicht nach Plugin-Updates suchen. Hermes aktualisieren, um dies zu aktivieren',
  autoUpdate: 'Automatisch aktualisieren',
  autoUpdateTip: (hours: number) =>
    `Plugin-Updates automatisch anwenden, wenn das Gateway prüft (alle ${hours} h). Neuer Code wird in neuen Sitzungen geladen.`,
  autoUpdateFailed: 'Automatische Plugin-Updates konnten nicht geändert werden'
}
