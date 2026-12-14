/**
 * Vendored from Hermes Desktop — do not refactor. See donor/README.md.
 * Source:  apps/desktop/src/app/settings/simplified-agent-feedback.tsx
 * Commit:  0d1146454c1f98757ec420f14ab480c29dc8367e (v1.0.3)
 * License: MIT — Copyright (c) 2025 Nous Research (LICENSE.donor)
 * Edits: none
 */
import { useState } from 'react'

import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { useI18n } from '@/i18n'
import { recordDislike } from '@/store/desktop-metrics'

import { ListRow } from './primitives'

/** Optional inline feedback after switching back; never delays restoring the original sidebar. */
export function SimplifiedAgentFeedback() {
  const { t } = useI18n()
  const copy = t.simplifiedAgents
  const [submitted, setSubmitted] = useState(false)

  if (submitted) {
    return (
      <p className="px-3 py-2 text-xs text-(--ui-text-tertiary)" role="status">
        {copy.feedbackThanks}
      </p>
    )
  }

  return (
    <ListRow
      action={
        <Select
          onValueChange={reason => {
            recordDislike('sidebar_disabled_reason', reason)
            setSubmitted(true)
          }}
        >
          <SelectTrigger aria-label={copy.feedbackTitle}>
            <SelectValue placeholder={copy.feedbackPlaceholder} />
          </SelectTrigger>
          <SelectContent>
            {Object.entries(copy.feedbackReasons).map(([reason, label]) => (
              <SelectItem key={reason} value={reason}>
                {label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      }
      title={copy.feedbackTitle}
    />
  )
}
