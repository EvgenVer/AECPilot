/**
 * Vendored from Hermes Desktop — do not refactor. See donor/README.md.
 * Source:  apps/desktop/src/i18n/ja_plugin_update_all.ts
 * Commit:  0d1146454c1f98757ec420f14ab480c29dc8367e (v1.0.3)
 * License: MIT — Copyright (c) 2025 Nous Research (LICENSE.donor)
 * Edits: none
 */
import type { PluginUpdateAllTranslations } from './types_plugin_update'

/** Plugins tab: "Update all" and the auto-update switch. */
export const jaPluginUpdateAll: PluginUpdateAllTranslations = {
  updateAll: 'すべて更新',
  updatingAll: '更新中…',
  updateAllTip: 'インストール済みのすべてのプラグインを確認し、確認不要な更新を適用します',
  updateAllDone: (updated: number, review: number, failed: number) =>
    `${updated} 件更新` + (review ? `、${review} 件は確認が必要` : '') + (failed ? `、${failed} 件失敗` : ''),
  updateAllNone: 'すべてのプラグインは最新です',
  updateAllFailed: 'プラグインを更新できませんでした',
  checkForUpdates: '更新を確認',
  checkingForUpdates: '確認中…',
  updatesAvailable: (count: number) => `${count} 件のプラグイン更新があります`,
  checkFailed: '更新を確認できませんでした',
  checkUnsupported: 'このバックエンドはプラグインの更新を確認できません。有効にするには Hermes を更新してください',
  autoUpdate: '自動更新',
  autoUpdateTip: (hours: number) =>
    `ゲートウェイの確認時（${hours} 時間ごと）にプラグインの更新を自動で適用します。更新されたコードは新しいセッションで読み込まれます。`,
  autoUpdateFailed: 'プラグインの自動更新を変更できませんでした'
}
