/**
 * Vendored from Hermes Desktop — do not refactor. See donor/README.md.
 * Source:  apps/desktop/src/app/discovery/held-prompt-run.ts
 * Commit:  0d1146454c1f98757ec420f14ab480c29dc8367e (v1.0.3)
 * License: MIT — Copyright (c) 2025 Nous Research (LICENSE.donor)
 * Edits: none
 */
import { useStore } from '@nanostores/react'
import { useEffect } from 'react'

import { $heldPrompt, takeHeldPromptOnce } from '@/store/held-prompt'
import { $onboardingPhase, $setupGuidePhase } from '@/store/onboarding-phase'
import { $gatewayState } from '@/store/session'
import { usePortalShell } from '@/store/shell-variant'
import { $signUpRequired } from '@/store/visitor-access'

import { requestComposerInsert } from '../chat/composer/focus'

/**
 * The message a visitor sent before signing up runs first once they are signed in (build plan 2A): as
 * soon as this window can run anything (signed in, connected, setup off screen), it is taken and sent
 * as a new chat, which opens. Taken before it is sent, so it runs once even across reloads and tabs; a
 * send that fails leaves it in the composer rather than losing it.
 */
export function useHeldPromptRun(submitToNewChat: (text: string) => Promise<unknown>): void {
  const portal = usePortalShell()
  const signUpRequired = useStore($signUpRequired)
  const connected = useStore($gatewayState) === 'open'
  const onboarding = useStore($onboardingPhase)
  const setupGuide = useStore($setupGuidePhase)
  const settingUp = onboarding === 'shown' || setupGuide === 'shown'
  const held = useStore($heldPrompt)

  useEffect(() => {
    if (!portal || signUpRequired || !connected || settingUp || !held) {
      return
    }

    takeHeldPromptOnce(text => {
      void submitToNewChat(text).catch(() => requestComposerInsert(text, { target: 'main' }))
    })
  }, [connected, held, portal, settingUp, signUpRequired, submitToNewChat])
}
