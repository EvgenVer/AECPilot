/**
 * Vendored from Hermes Desktop — do not refactor. See donor/README.md.
 * Source:  apps/desktop/src/app/settings/settings-back.ts
 * Commit:  d8778557d325ba4ad5c7da02ec9717c7e7b72e66 (v1.1.2)
 * License: MIT — Copyright (c) 2025 Nous Research (LICENSE.donor)
 * Edits: none
 */
import { parsePath } from 'react-router'

import { $portalShell } from '@/store/shell-variant'

import { SETTINGS_ROUTE } from '../routes'

/** Agent pages share /settings but own their navigation (including the unsaved draft guard). */
export function globalSettingsPage(search: string) {
  const params = new URLSearchParams(search)

  if (params.get('agentProfile')) {
    return null
  }

  const tab = params.get('tab')

  return tab === null || tab === 'home' ? 'home' : 'detail'
}

/** Consume Back even on the home, where it must not fall through to the window's history. */
export function handleSettingsBack(
  navigate: (to: string, options: { replace: boolean }) => void,
  { pathname, search = '' } = parsePath(window.location.hash.slice(1))
): boolean {
  if (pathname !== SETTINGS_ROUTE || !$portalShell.get()) {
    return false
  }

  const page = globalSettingsPage(search)

  if (page === 'detail') {
    navigate(SETTINGS_ROUTE, { replace: true })
  }

  return page !== null
}
