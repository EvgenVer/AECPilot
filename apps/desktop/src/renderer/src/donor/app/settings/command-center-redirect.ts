/**
 * Vendored from Hermes Desktop — do not refactor. See donor/README.md.
 * Source:  apps/desktop/src/app/settings/command-center-redirect.ts
 * Commit:  0d1146454c1f98757ec420f14ab480c29dc8367e (v1.0.3)
 * License: MIT — Copyright (c) 2025 Nous Research (LICENSE.donor)
 * Edits: none
 */
import { NEW_CHAT_ROUTE, SETTINGS_ROUTE } from '../routes'

/** Where a `/command-center?section=…` link lands in the redesign. Classic keeps the overlay; the
 *  redesign has no Command Center, so sessions fall back to Chats and the other panels move into
 *  Settings (`system`/`maintenance`/an unnamed section → System, `usage` → Usage). */
export function commandCenterRedirectTarget(search: string): string {
  const section = new URLSearchParams(search).get('section')

  if (section === 'sessions') {
    return NEW_CHAT_ROUTE
  }

  return section === 'usage' ? `${SETTINGS_ROUTE}?tab=usage` : `${SETTINGS_ROUTE}?tab=system`
}
