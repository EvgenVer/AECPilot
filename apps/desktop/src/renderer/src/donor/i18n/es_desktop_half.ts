/**
 * Vendored from Hermes Desktop — do not refactor. See donor/README.md.
 * Source:  apps/desktop/src/i18n/es_desktop_half.ts
 * Commit:  0d1146454c1f98757ec420f14ab480c29dc8367e (v1.0.3)
 * License: MIT — Copyright (c) 2025 Nous Research (LICENSE.donor)
 * Edits: none
 */
import type { DesktopHalfMismatchTranslations } from './types_plugin_update'

/** Plugins: an agent's package differs from the app's one copy of its desktop half. */
export const esDesktopHalf: DesktopHalfMismatchTranslations = {
  desktopHalfMismatch: (agent, agentVersion, appVersion) => `${agent} tiene ${agentVersion} · la app usa ${appVersion}`,
  useDesktopHalfInApp: version => `Usar ${version} en la app`,
  desktopHalfInApp: (name, version) => `La app ahora usa ${name} ${version}`,
  desktopHalfAdoptFailed: name => `No se pudo cambiar la copia de ${name} de la app`,
  desktopHalfRefused: (name, reason) =>
    `La app conserva su copia de ${name}: se rechazó la nueva mitad de escritorio del paquete (${reason})`
}
