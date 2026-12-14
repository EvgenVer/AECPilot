/**
 * Vendored from Hermes Desktop — do not refactor. See donor/README.md.
 * Source:  apps/desktop/src/app/discovery/sign-up-link.tsx
 * Commit:  0d1146454c1f98757ec420f14ab480c29dc8367e (v1.0.3)
 * License: MIT — Copyright (c) 2025 Nous Research (LICENSE.donor)
 * Edits: none
 */
import { startSignUp } from '@/store/visitor-access'

import { useFirstTimeCopy } from './first-time-copy'

/** "Sign up to start" at the top end of the composer while sign up is required (Figma 18695:18460),
 *  where the model row sits once there is an account to pick a model for. */
export function ComposerSignUpLink() {
  const copy = useFirstTimeCopy().landing

  return (
    <button className="discovery-composer-sign-up" onClick={() => startSignUp('chat')} type="button">
      {copy.signUp}
    </button>
  )
}
