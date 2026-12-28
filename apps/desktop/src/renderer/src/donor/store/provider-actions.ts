/**
 * Vendored from Hermes Desktop — do not refactor. See donor/README.md.
 * Source:  apps/desktop/src/store/provider-actions.ts
 * Commit:  d8778557d325ba4ad5c7da02ec9717c7e7b72e66 (v1.1.2)
 * License: MIT — Copyright (c) 2025 Nous Research (LICENSE.donor)
 * Edits: none
 */
import { map } from 'nanostores'

import type { CatalogAction, CatalogOperation, CatalogReview } from '@/types/skill-catalog'

export interface ProviderAction {
  identifier: string
  action: CatalogAction
  review?: CatalogReview
  operation?: CatalogOperation
  busy: boolean
  uncertain?: boolean
  view?: symbol
  error?: string
}

// Window-lifetime action state, never discovery data or disk-persisted tokens: a confirm in
// flight outlives its view and stays bound to its captured scope. The identifier includes the
// provider's owner-qualified source id.
export const $providerActions = map<Record<string, ProviderAction | undefined>>({})

export const providerActionKey = (scope: string, identifier: string) => JSON.stringify([scope, identifier])
