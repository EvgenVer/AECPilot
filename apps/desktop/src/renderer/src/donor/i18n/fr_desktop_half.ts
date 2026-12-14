/**
 * Vendored from Hermes Desktop — do not refactor. See donor/README.md.
 * Source:  apps/desktop/src/i18n/fr_desktop_half.ts
 * Commit:  0d1146454c1f98757ec420f14ab480c29dc8367e (v1.0.3)
 * License: MIT — Copyright (c) 2025 Nous Research (LICENSE.donor)
 * Edits: none
 */
import type { DesktopHalfMismatchTranslations } from './types_plugin_update'

/** Plugins: an agent's package differs from the app's one copy of its desktop half. */
export const frDesktopHalf: DesktopHalfMismatchTranslations = {
  desktopHalfMismatch: (agent, agentVersion, appVersion) => `${agent} a ${agentVersion} · l’app utilise ${appVersion}`,
  useDesktopHalfInApp: version => `Utiliser ${version} dans l’app`,
  desktopHalfInApp: (name, version) => `L’app utilise maintenant ${name} ${version}`,
  desktopHalfAdoptFailed: name => `Impossible de changer la copie de ${name} utilisée par l’app`,
  desktopHalfRefused: (name, reason) =>
    `L’app garde sa copie de ${name} : la nouvelle moitié bureau du paquet a été refusée (${reason})`
}
