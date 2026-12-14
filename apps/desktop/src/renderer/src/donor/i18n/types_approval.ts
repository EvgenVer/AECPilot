/**
 * Vendored from Hermes Desktop — do not refactor. See donor/README.md.
 * Source:  apps/desktop/src/i18n/types_approval.ts
 * Commit:  0d1146454c1f98757ec420f14ab480c29dc8367e (v1.0.3)
 * License: MIT — Copyright (c) 2025 Nous Research (LICENSE.donor)
 * Edits: none
 */
export interface ApprovalCopy {
  gatewayDisconnected: string
  sendFailed: string
  reconnect: string
  timedOutSystemLine: string
  openSafetySettings: string
  run: string
  command: string
  commandDetails: string
  moreOptions: string
  allowSession: string
  alwaysAllowMenu: string
  jumpToApproval: string
  reject: string
  alwaysTitle: string
  alwaysDescription: (pattern: string) => string
  alwaysAllow: string
  deny: string
  allow: string
  allowHint: string
  denyReason: string
  denyReasonPlaceholder: string
  access: {
    title: string
    readOnly: string
    readWrite: string
    timedOut: (folder: string) => string
    alwaysTitle: string
    alwaysDescription: string
  }
  network: {
    title: string
    timedOut: (site: string) => string
    alwaysTitle: string
    alwaysDescription: string
  }
  /** The card a remote agent's `device.authorize` raises in Ask every time mode, and the tool row badge. */
  device: DeviceConsentCopy
}

export interface DeviceConsentCopy {
  title: string
  allowOnce: string
  allowSession: string
  deny: string
  /** On a tool row whose call ran on the user's computer (`device: "user"`). */
  badge: string
  badgeHint: string
  sendFailed: string
}
