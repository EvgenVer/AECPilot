/**
 * Vendored from Hermes Desktop — do not refactor. See donor/README.md.
 * Source:  apps/desktop/src/app/contrib/main-window-overlays.tsx
 * Commit:  0d1146454c1f98757ec420f14ab480c29dc8367e (v1.0.3)
 * License: MIT — Copyright (c) 2025 Nous Research (LICENSE.donor)
 * Edits:
 *   [3] the first-run provider picker registered is ours
 *       (`aec/onboarding/OnboardingOverlay.tsx`, the owner's provider order D-174/D-188)
 *       instead of `@/components/onboarding`'s (moved here from wiring.tsx in v1.0.3)
 *   [3] their onboarding end card is HX26, the shared-metrics consent dialog is
 *       HX31 and the free-tier sign-in dialog is their cloud (HX3): not mounted;
 *       `onSelectModel` stays in the props for the call site
 * (no other edits)
 */
import type { ComponentProps } from 'react'

import { DesktopInstallOverlay } from '@/components/desktop-install-overlay'
import { DesktopOnboardingOverlay } from '../../../aec/onboarding/OnboardingOverlay'
import { isAuxiliaryWindow } from '@/store/windows'

type MainWindowOverlaysProps = Pick<
  ComponentProps<typeof DesktopOnboardingOverlay>,
  'enabled' | 'profile' | 'requestGateway' | 'onCompleted'
> &
  // EDIT [3]: the free-tier dialog's `onSelectModel` prop type, spelled out (HX3).
  { onSelectModel: (...args: never[]) => unknown }

/** App-level prompts stay available even when the user hides all shell chrome. */
export function MainWindowOverlays({
  enabled,
  profile,
  requestGateway,
  onSelectModel: _onSelectModel,
  onCompleted
}: MainWindowOverlaysProps) {
  if (isAuxiliaryWindow()) {
    return null
  }

  return (
    <>
      <DesktopInstallOverlay />
      <DesktopOnboardingOverlay
        enabled={enabled}
        onCompleted={onCompleted}
        profile={profile}
        requestGateway={requestGateway}
      />
      {/* EDIT [3]: their onboarding end card is HX26, the shared-metrics consent
          dialog is HX31, the free-tier sign-in dialog is their cloud (HX3). */}
    </>
  )
}
