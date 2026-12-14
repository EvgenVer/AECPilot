/**
 * Vendored from Hermes Desktop — do not refactor. See donor/README.md.
 * Source:  apps/desktop/src/i18n/ru_desktop_half.ts
 * Commit:  0d1146454c1f98757ec420f14ab480c29dc8367e (v1.0.3)
 * License: MIT — Copyright (c) 2025 Nous Research (LICENSE.donor)
 * Edits: none
 */
import type { DesktopHalfMismatchTranslations } from './types_plugin_update'

/** Plugins: an agent's package differs from the app's one copy of its desktop half. */
export const ruDesktopHalf: DesktopHalfMismatchTranslations = {
  desktopHalfMismatch: (agent, agentVersion, appVersion) =>
    `У ${agent} версия ${agentVersion} · приложение использует ${appVersion}`,
  useDesktopHalfInApp: version => `Использовать ${version} в приложении`,
  desktopHalfInApp: (name, version) => `Приложение теперь использует ${name} ${version}`,
  desktopHalfAdoptFailed: name => `Не удалось сменить копию ${name} в приложении`,
  desktopHalfRefused: (name, reason) =>
    `Приложение оставило свою копию ${name}: новая десктопная часть пакета отклонена (${reason})`
}
