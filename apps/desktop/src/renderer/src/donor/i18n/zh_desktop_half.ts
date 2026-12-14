/**
 * Vendored from Hermes Desktop — do not refactor. See donor/README.md.
 * Source:  apps/desktop/src/i18n/zh_desktop_half.ts
 * Commit:  0d1146454c1f98757ec420f14ab480c29dc8367e (v1.0.3)
 * License: MIT — Copyright (c) 2025 Nous Research (LICENSE.donor)
 * Edits: none
 */
import type { DesktopHalfMismatchTranslations } from './types_plugin_update'

/** Plugins: an agent's package differs from the app's one copy of its desktop half. */
export const zhDesktopHalf: DesktopHalfMismatchTranslations = {
  desktopHalfMismatch: (agent, agentVersion, appVersion) =>
    `${agent} 安装的是 ${agentVersion} · 应用正在运行 ${appVersion}`,
  useDesktopHalfInApp: version => `在应用中使用 ${version}`,
  desktopHalfInApp: (name, version) => `应用现在运行 ${name} ${version}`,
  desktopHalfAdoptFailed: name => `无法切换应用中的 ${name}`,
  desktopHalfRefused: (name, reason) => `应用保留了 ${name} 的现有副本：该软件包的新桌面部分被拒绝（${reason}）`
}
