/**
 * Vendored from Hermes Desktop — do not refactor. See donor/README.md.
 * Source:  apps/desktop/src/lib/route-owner.ts
 * Commit:  0d1146454c1f98757ec420f14ab480c29dc8367e (v1.0.3)
 * License: MIT — Copyright (c) 2025 Nous Research (LICENSE.donor)
 * Edits: none
 */
import { LOCAL_CONNECTION_ID } from '@hermes/shared'

export const NEW_CHAT_ROUTE = '/'

export interface SessionRouteOwner {
  connectionId?: null | string
  profile?: null | string
  targetProfile?: null | string
}

export interface ParsedSessionRouteOwner {
  connectionId: string
  profile: string
}

/** The pathname of a router target (strips `?query` and `#hash`). */
export function routePathname(to: string): string {
  const cut = to.search(/[?#]/)

  return cut === -1 ? to : to.slice(0, cut)
}

export function normalizedRouteOwner(owner?: SessionRouteOwner | null): ParsedSessionRouteOwner | null {
  if (!owner) {
    return null
  }

  const connectionId = owner.connectionId?.trim() || LOCAL_CONNECTION_ID
  const profile = (owner.targetProfile ?? owner.profile ?? '').trim() || 'default'

  return { connectionId, profile }
}

export function sessionRouteOwner(search: string): ParsedSessionRouteOwner | null {
  const query = search.startsWith('?') ? search.slice(1) : search

  if (!query) {
    return null
  }

  const params = new URLSearchParams(query)
  const connectionId = params.get('connection')?.trim() || ''
  const profile = params.get('profile')?.trim() || ''

  if (connectionId && connectionId !== LOCAL_CONNECTION_ID) {
    return { connectionId, profile: profile || 'default' }
  }

  if (profile) {
    return { connectionId: LOCAL_CONNECTION_ID, profile }
  }

  return null
}
