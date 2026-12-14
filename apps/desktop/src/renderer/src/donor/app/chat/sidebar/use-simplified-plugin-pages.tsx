/**
 * Vendored from Hermes Desktop — do not refactor. See donor/README.md.
 * Source:  apps/desktop/src/app/chat/sidebar/use-simplified-plugin-pages.tsx
 * Commit:  0d1146454c1f98757ec420f14ab480c29dc8367e (v1.0.3)
 * License: MIT — Copyright (c) 2025 Nous Research (LICENSE.donor)
 * Edits: none
 */
import { useStore } from '@nanostores/react'

import { Codicon } from '@/components/ui/codicon'
import { useContributions } from '@/contrib/react/use-contributions'
import { $interfaceMode, shownInMode } from '@/store/interface-mode'

import { SIDEBAR_NAV_AREA, type SidebarNavContribution } from '../../routes'

/** The rail's plugin destinations, in registry order. The rail applies `sidebarNav.prefs` over them
 *  together with its own movable destinations, as classic does over its nav rows. */
export function useSimplifiedPluginPages() {
  const contributions = useContributions(SIDEBAR_NAV_AREA)
  const mode = useStore($interfaceMode)

  return contributions.flatMap(contribution => {
    const data = contribution.data as Partial<SidebarNavContribution> | undefined

    if (!data?.path?.startsWith('/') || !data.label || !shownInMode(mode)(data)) {
      return []
    }

    return [
      {
        id: contribution.id,
        label: data.label,
        route: data.path,
        icon: (props: { className?: string }) => <Codicon name={data.codicon || 'plug'} {...props} />
      }
    ]
  })
}
