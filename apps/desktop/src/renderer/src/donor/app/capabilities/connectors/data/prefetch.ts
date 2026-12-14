/**
 * Vendored from Hermes Desktop — do not refactor. See donor/README.md.
 * Source:  apps/desktop/src/app/capabilities/connectors/data/prefetch.ts
 * Commit:  0d1146454c1f98757ec420f14ab480c29dc8367e (v1.0.3)
 * License: MIT — Copyright (c) 2025 Nous Research (LICENSE.donor)
 * Edits: none
 */
import { useEffect, useMemo } from 'react'

import type { ProfileScope } from '@/hermes'
import { queryClient } from '@/lib/query-client'

import type { ConnectorCardModel } from '../types'

import { connectorToolsQueryOptions } from './queries'

const PREFETCH_LIMIT = 3

// Only a connected hosted account has tools to list; an unconnected card's read is a wasted gateway call, and a
// model provider's app has none.
export function hasConnectedTools(card: ConnectorCardModel): boolean {
  return card.provider === undefined && card.ways.hosted?.state === 'connected'
}

export function prefetchConnectorTools(scope: ProfileScope, card: ConnectorCardModel): void {
  if (hasConnectedTools(card)) {
    void queryClient.prefetchQuery(connectorToolsQueryOptions(scope, card.slug))
  }
}

export function usePrefetchConnectedTools(scope: ProfileScope, cards: readonly ConnectorCardModel[]): void {
  const slugs = useMemo(() => cards.filter(hasConnectedTools).map(card => card.slug), [cards])

  useEffect(() => {
    let stopped = false
    const queue = [...slugs]

    const next = async (): Promise<void> => {
      const slug = queue.shift()

      if (slug === undefined || stopped) {
        return
      }

      await queryClient.prefetchQuery(connectorToolsQueryOptions(scope, slug))

      return next()
    }

    void Promise.all(Array.from({ length: Math.min(PREFETCH_LIMIT, queue.length) }, () => next()))

    return () => {
      stopped = true
    }
  }, [scope, slugs])
}
