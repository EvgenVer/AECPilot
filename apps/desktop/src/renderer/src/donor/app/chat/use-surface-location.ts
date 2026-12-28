/**
 * Vendored from Hermes Desktop — do not refactor. See donor/README.md.
 * Source:  apps/desktop/src/app/chat/use-surface-location.ts
 * Commit:  d8778557d325ba4ad5c7da02ec9717c7e7b72e66 (v1.1.2)
 * License: MIT — Copyright (c) 2025 Nous Research (LICENSE.donor)
 * Edits: none
 */
import { use } from 'react'
import { type Location, UNSAFE_LocationContext as LocationContext } from 'react-router'

const NO_ROUTE: Location = { hash: '', key: 'default', pathname: '/', search: '', state: null }

/**
 * The route as a chat surface sees it: the primary chat follows the URL, a tab's chat has none.
 *
 * Every opened tab keeps its chat mounted, so subscribing them all to the router redrew each hidden
 * chat, composer and all, on every switch. `use` is what lets a tab skip the subscription. A
 * surface never changes kind while mounted.
 */
export function useSurfaceLocation(isPrimary: boolean): Location {
  return isPrimary ? use(LocationContext).location : NO_ROUTE
}
