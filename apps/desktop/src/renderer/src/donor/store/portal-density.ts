/**
 * Vendored from Hermes Desktop — do not refactor. See donor/README.md.
 * Source:  apps/desktop/src/store/portal-density.ts
 * Commit:  0d1146454c1f98757ec420f14ab480c29dc8367e (v1.0.3)
 * License: MIT — Copyright (c) 2025 Nous Research (LICENSE.donor)
 * Edits: none
 */
/**
 * The redesign's spacing: comfortable (the default, as Figma draws it) or compact (shorter rows).
 * A shell choice beside the accent (./portal-accent.ts), saved and painted the same way: a
 * machine-level UI preference (`lib/ui-preferences/keys.ts`) mirrored as one attribute on `<html>`
 * (`data-portal-density`, absent at the default) that only the redesign's tokens read
 * (`app/redesign/tokens/space.css`). Classic has its own setting (./session-list-density.ts).
 */

import { persistentAtom } from '@/lib/persisted'

export const PORTAL_DENSITIES = ['comfortable', 'compact'] as const

export type PortalDensity = (typeof PORTAL_DENSITIES)[number]

export const $portalDensity = persistentAtom<PortalDensity>('hermes.desktop.portalDensity.v1', 'comfortable', {
  decode: raw => (raw === 'compact' ? raw : 'comfortable'),
  encode: value => (value === 'comfortable' ? null : value)
})

export function setPortalDensity(density: PortalDensity): void {
  $portalDensity.set(density)
}

/** main.tsx, before first render: mirror the choice onto `<html>` and follow every change. */
export function installPortalDensityAttribute(root: HTMLElement = document.documentElement): () => void {
  return $portalDensity.subscribe(density => {
    if (density === 'comfortable') {
      delete root.dataset.portalDensity
    } else {
      root.dataset.portalDensity = density
    }
  })
}
