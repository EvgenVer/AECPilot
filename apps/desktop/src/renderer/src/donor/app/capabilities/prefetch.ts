/**
 * Vendored from Hermes Desktop — do not refactor. See donor/README.md.
 * Source:  apps/desktop/src/app/capabilities/prefetch.ts
 * Commit:  0d1146454c1f98757ec420f14ab480c29dc8367e (v1.0.3)
 * License: MIT — Copyright (c) 2025 Nous Research (LICENSE.donor)
 * Edits: none
 */
import { getProfiles, getSkills, getToolsets } from '@/hermes'
import { queryClient } from '@/lib/query-client'
import { $activeGatewayProfile } from '@/store/profile'

import { CAPABILITY_PROFILES_KEY } from './scope-selector'
import { skillsQueryKey } from './skills/skills-data'
import { toolsetsQueryKey } from './toolsets/toolsets-data'

/** Warm what the Capabilities page reads before it can lay out (the installed Skills and Tools lists
 *  its tabs count and the Tools tab waits on, and the scope roster) for the scope it opens on, under
 *  the page's own keys, so a rail click paints its final layout from the cache. The ~100k-row skill
 *  feed is not warmed: parsing it would block the idle window it runs in. */
const PREFETCH_STALE_MS = 30_000

export async function prefetchCapabilitiesInventory(): Promise<void> {
  const scope = $activeGatewayProfile.get() ?? null

  await Promise.all([
    queryClient.prefetchQuery({
      queryFn: () => getSkills(scope),
      queryKey: skillsQueryKey(scope),
      staleTime: PREFETCH_STALE_MS
    }),
    queryClient.prefetchQuery({
      queryFn: () => getToolsets(scope),
      queryKey: toolsetsQueryKey(scope),
      staleTime: PREFETCH_STALE_MS
    }),
    queryClient.prefetchQuery({
      queryFn: () => getProfiles(),
      queryKey: CAPABILITY_PROFILES_KEY,
      staleTime: PREFETCH_STALE_MS
    })
  ])
}
