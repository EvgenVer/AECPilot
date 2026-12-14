/**
 * Vendored from Hermes Desktop — do not refactor. See donor/README.md.
 * Source:  apps/desktop/src/app/capabilities/tools-route.ts
 * Commit:  0d1146454c1f98757ec420f14ab480c29dc8367e (v1.0.3)
 * License: MIT — Copyright (c) 2025 Nous Research (LICENSE.donor)
 * Edits: none
 */
import { CAPABILITIES_ROUTE, SETTINGS_ROUTE } from '@/app/routes'

/** Where "Tools" is: classic has a Tools tab on Capabilities; the redesign has none, because an
 *  agent's tools are switched in that agent's settings. */
export function toolsRoute(portal: boolean, profile: string): string {
  return portal
    ? `${SETTINGS_ROUTE}?${new URLSearchParams({ agentProfile: profile, panel: 'capabilities', tab: 'toolsets' })}`
    : `${CAPABILITIES_ROUTE}?tab=toolsets`
}
