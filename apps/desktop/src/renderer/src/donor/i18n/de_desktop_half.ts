/**
 * Vendored from Hermes Desktop — do not refactor. See donor/README.md.
 * Source:  apps/desktop/src/i18n/de_desktop_half.ts
 * Commit:  0d1146454c1f98757ec420f14ab480c29dc8367e (v1.0.3)
 * License: MIT — Copyright (c) 2025 Nous Research (LICENSE.donor)
 * Edits: none
 */
import type { DesktopHalfMismatchTranslations } from './types_plugin_update'

/** Plugins: an agent's package differs from the app's one copy of its desktop half. */
export const deDesktopHalf: DesktopHalfMismatchTranslations = {
  desktopHalfMismatch: (agent, agentVersion, appVersion) =>
    `${agent} hat ${agentVersion} · die App nutzt ${appVersion}`,
  useDesktopHalfInApp: version => `${version} in der App verwenden`,
  desktopHalfInApp: (name, version) => `Die App nutzt jetzt ${name} ${version}`,
  desktopHalfAdoptFailed: name => `Die App-Kopie von ${name} konnte nicht gewechselt werden`,
  desktopHalfRefused: (name, reason) =>
    `Die App behält ihre Kopie von ${name}: Die neue Desktop-Hälfte des Pakets wurde abgelehnt (${reason})`
}
