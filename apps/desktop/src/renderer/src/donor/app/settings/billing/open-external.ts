/**
 * Vendored from Hermes Desktop — do not refactor. See donor/README.md.
 * Source:  apps/desktop/src/app/settings/billing/open-external.ts
 * Commit:  0d1146454c1f98757ec420f14ab480c29dc8367e (v1.0.3)
 * License: MIT — Copyright (c) 2025 Nous Research (LICENSE.donor)
 * Edits: none
 */
import { openExternalLink } from '@/lib/external-link'

// Optional-arg convenience over the canonical opener — the billing rows pass
// possibly-undefined URLs straight through from their view models.
export function openExternal(url?: string) {
  if (url) {
    openExternalLink(url)
  }
}

// Strip a trailing Unicode arrow (`↗`) from labels that render beside an
// `<ExternalLink />` icon so the button never shows two arrows side by side.
export function externalActionLabel(label: string): string {
  return label.replace(/\s*↗\s*$/, '')
}
