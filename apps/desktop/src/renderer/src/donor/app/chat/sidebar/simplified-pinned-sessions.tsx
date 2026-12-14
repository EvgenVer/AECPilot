/**
 * Vendored from Hermes Desktop — do not refactor. See donor/README.md.
 * Source:  apps/desktop/src/app/chat/sidebar/simplified-pinned-sessions.tsx
 * Commit:  0d1146454c1f98757ec420f14ab480c29dc8367e (v1.0.3)
 * License: MIT — Copyright (c) 2025 Nous Research (LICENSE.donor)
 * Edits: none
 */
import { useStore } from '@nanostores/react'
import type { ComponentProps } from 'react'

import { FadeScroll } from '@/components/ui/fade-scroll'
import { useI18n } from '@/i18n'
import { $portalPinnedSectionOpen } from '@/store/agent-sidebar-preferences'
import { recordIaAction } from '@/store/ia-metrics'

import { FocusedSessionList } from './focused-session-list'
import { PortalSectionHeader } from './portal/portal-section-header'

/** Pinned is drawn only while it holds rows (HADESK-132); an empty one is the sidebar's own drop
 *  shelf (see PortalPinnedShelf). */
export function SimplifiedPinnedSessions(props: ComponentProps<typeof FocusedSessionList>) {
  const { t } = useI18n()
  const pinsOpen = useStore($portalPinnedSectionOpen)

  return (
    <section
      aria-label={t.sidebar.pinned}
      className="portal-section"
      data-open={pinsOpen}
      data-session-pin-drop=""
      data-slot="pinned-section"
    >
      <PortalSectionHeader
        label={t.sidebar.pinned}
        onToggle={() => {
          recordIaAction(pinsOpen ? 'ia.section.pinned_collapsed' : 'ia.section.pinned_expanded')
          $portalPinnedSectionOpen.set(!pinsOpen)
        }}
        open={pinsOpen}
      />
      {pinsOpen && (
        <FadeScroll className="portal-section-scroll" maxHeight="none">
          <FocusedSessionList {...props} showAgent />
        </FadeScroll>
      )}
    </section>
  )
}
