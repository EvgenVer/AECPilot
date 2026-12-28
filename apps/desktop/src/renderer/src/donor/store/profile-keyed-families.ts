/**
 * Vendored from Hermes Desktop — do not refactor. See donor/README.md.
 * Source:  apps/desktop/src/store/profile-keyed-families.ts
 * Commit:  d8778557d325ba4ad5c7da02ec9717c7e7b72e66 (v1.1.2)
 * License: MIT — Copyright (c) 2025 Nous Research (LICENSE.donor)
 * Edits: none
 */
import { LOCAL_CONNECTION_ID } from '@hermes/shared'

import { dropBrowserProfilePrefs } from '@/lib/browser-profile-prefs'

import { dropQueuedLaunchPicksForProfile } from './composer-queued-pick'
import { dropPreviewTabsForProfile } from './preview'
import { normalizeProfileKey } from './profile'
import { dropResumeLastSessionForProfile } from './resume-last-session'

/** The other profile-keyed families a deleted profile leaves behind: a later same-named profile must
 *  not inherit its browser tabs, browser prefs, queued launch picks or cached resume preference. */
export function dropProfileKeyedFamilies(
  name: string,
  route?: { connectionId?: string; profile?: string; targetProfile?: string }
): void {
  const connection = String(route?.connectionId ?? '').trim()
  const target = normalizeProfileKey(route?.targetProfile || route?.profile || name)

  // F4: the cookie jar lives in LOCAL userData — clear it only for a LOCAL delete, never a remote one.
  dropPreviewTabsForProfile(name, (connection || LOCAL_CONNECTION_ID) === LOCAL_CONNECTION_ID)
  dropBrowserProfilePrefs(name, connection || undefined)
  dropQueuedLaunchPicksForProfile(name, route ? (route.connectionId ?? '') : undefined)
  dropResumeLastSessionForProfile(target, route ? (route.connectionId ?? '') : undefined)
}
