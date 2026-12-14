/**
 * Vendored from Hermes Desktop — do not refactor. See donor/README.md.
 * Source:  apps/desktop/src/i18n/types_update_channel.ts
 * Commit:  0d1146454c1f98757ec420f14ab480c29dc8367e (v1.0.3)
 * License: MIT — Copyright (c) 2025 Nous Research (LICENSE.donor)
 * Edits: none
 */
/** About ▸ Updates: the source checkout's update channel selector. */
export interface UpdateChannelCopy {
  title: string
  /** Label for the connected remote backend's channel when shown beside the client's own channel. */
  backendTitle: string
  description: string
  stable: string
  main: string
  stableConfirmTitle: string
  stableConfirmBody: string
  stableConfirm: string
  failed: string
  /** Version details: the row naming this install's update channel. */
  detailsLabel: string
  /** A source checkout following a branch other than main. */
  branch: (name: string) => string
  /** Updates overlay: opens Settings › About › Updates, where the channel is chosen. */
  change: string
  /** Up to date on stable: names the release the install is pinned to. */
  latestRelease: (version: string) => string
  /** Updates overlay title: the channel's target release is older than this checkout (a rollback). */
  rollbackTitle: (version: string) => string
  /** Installing the older release moves the checkout back; says so plainly. */
  rollbackBody: (version: string) => string
  /** A release `hermes update` refuses: this install keeps its build until a newer release ships. */
  heldBody: (version: string) => string
  /** Updates overlay install button for that rollback. */
  rollbackAction: (version: string) => string
  /** Update dialog link to every change in a commit-line update. */
  allChanges: string
  packagedStableDescription: string
  packagedStoreDescription: string
  packagedCanaryDescription: string
  packagedChannelDescription: (channel: string) => string
  aboutCanary: string
  downloadCanary: string
  downloadStable: string
}
