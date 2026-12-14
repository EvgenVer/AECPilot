/**
 * Vendored from Hermes Desktop — do not refactor. See donor/README.md.
 * Source:  apps/desktop/src/lib/real-profile-unavailable.ts
 * Commit:  0d1146454c1f98757ec420f14ab480c29dc8367e (v1.0.3)
 * License: MIT — Copyright (c) 2025 Nous Research (LICENSE.donor)
 * Edits: none
 */
import type { StatusResponse } from '@/types/hermes'

/** The reason shown with a disabled real-profile switch: a default browser that was never launched
 *  only needs opening once; anything else (no supported default Chromium) cannot be fixed from here. */
export function realProfileUnavailableText(
  copy: { unavailable: string; unavailableNoProfile: string },
  blocker: StatusResponse['real_browser_profile_blocker']
): string {
  return blocker === 'no_profile' ? copy.unavailableNoProfile : copy.unavailable
}
