/**
 * Vendored from Hermes Desktop — do not refactor. See donor/README.md.
 * Source:  apps/desktop/src/app/chat/sidebar/portal/portal-collapsed-rollup.tsx
 * Commit:  0d1146454c1f98757ec420f14ab480c29dc8367e (v1.0.3)
 * License: MIT — Copyright (c) 2025 Nous Research (LICENSE.donor)
 * Edits: none
 */
import { PortalStatusGlyph } from '@/components/ui/portal-status-glyph'
import { type Translations, useI18n } from '@/i18n'
import { cn } from '@/lib/utils'
import type { CollapsedLiveSummary } from '@/store/session-dot-state'

import { PortalTypeLabel, type TypeLabelSegment } from './portal-type-label'

type RowCopy = Translations['sidebar']['row']

export function buildCollapsedRollupSegments(summary: CollapsedLiveSummary, r: RowCopy): TypeLabelSegment[] {
  const parts: TypeLabelSegment[] = []

  if (summary.needsInput > 0) {
    parts.push({ text: r.rollupNeedsYou(summary.needsInput), tone: 'attention' })
  }

  if (summary.working > 0) {
    parts.push({ text: r.rollupWorking(summary.working), tone: 'brand' })
  }

  if (summary.running > 0) {
    parts.push({ text: r.rollupRunning(summary.running), tone: 'brand' })
  }

  const joined: TypeLabelSegment[] = []

  parts.forEach((part, index) => {
    if (index > 0) {
      joined.push({ text: ' · ', tone: 'muted' })
    }

    joined.push(part)
  })

  return joined
}

export function formatCollapsedRollupSpoken(summary: CollapsedLiveSummary, r: RowCopy): string {
  const parts: string[] = []

  if (summary.needsInput > 0) {
    parts.push(r.rollupNeedsYou(summary.needsInput))
  }

  if (summary.working > 0) {
    parts.push(r.rollupWorking(summary.working))
  }

  if (summary.running > 0) {
    parts.push(r.rollupRunning(summary.running))
  }

  return parts.join(', ')
}

export interface PortalCollapsedRollupProps {
  align?: 'end' | 'start'
  className?: string
  slotKey: string
  summary: CollapsedLiveSummary
}

export function PortalCollapsedRollup({ align = 'end', className, slotKey, summary }: PortalCollapsedRollupProps) {
  const { t } = useI18n()

  if (!summary.dominant) {
    return null
  }

  const segments = buildCollapsedRollupSegments(summary, t.sidebar.row)

  return (
    <span
      aria-hidden="true"
      className={cn('portal-collapsed-rollup', className)}
      data-slot="collapsed-live-rollup"
      data-state={summary.dominant}
    >
      <PortalStatusGlyph state={summary.dominant} />
      <PortalTypeLabel align={align} segments={segments} slotKey={slotKey} />
    </span>
  )
}
