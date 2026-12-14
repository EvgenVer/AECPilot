/**
 * Vendored from Hermes Desktop — do not refactor. See donor/README.md.
 * Source:  apps/desktop/src/app/settings/onboarding-settings.tsx
 * Commit:  0d1146454c1f98757ec420f14ab480c29dc8367e (v1.0.3)
 * License: MIT — Copyright (c) 2025 Nous Research (LICENSE.donor)
 * Edits: none
 */
import { useStore } from '@nanostores/react'
import { useState } from 'react'

import { useGatewayRequest } from '@/app/gateway/hooks/use-gateway-request'
import { firstRunIntro } from '@/components/onboarding/first-run/kickoff'
import { Button } from '@/components/ui/button'
import { useI18n } from '@/i18n'
import { notifyError } from '@/store/notifications'
import { $onboardingChatOpener, startOnboarding } from '@/store/onboarding-run'
import { startOnboarding as startSetupGuide } from '@/store/setup-guide'
import { $setupGuideOnboarding } from '@/store/shell-policy'

import { ListRow } from './primitives'

/** Advanced → Run onboarding again. */
export function OnboardingSettings() {
  const { t } = useI18n()
  const copy = t.firstRun.rerun
  const setupGuide = useStore($setupGuideOnboarding)
  const { requestGateway } = useGatewayRequest()
  const [starting, setStarting] = useState(false)

  const rerun = async () => {
    setStarting(true)

    try {
      const open = $onboardingChatOpener.get()

      const started = setupGuide
        ? await startSetupGuide(requestGateway)
        : open !== null && (await startOnboarding(requestGateway, open, { intro: firstRunIntro(), rerun: true }))

      if (!started) {
        notifyError(null, copy.failed)
      }
    } catch (error) {
      notifyError(error, copy.failed)
    } finally {
      setStarting(false)
    }
  }

  return (
    <ListRow
      action={
        <Button disabled={starting} onClick={() => void rerun()} size="sm" variant="outline">
          {copy.action}
        </Button>
      }
      description={setupGuide ? t.firstRun.guide.intro : copy.description}
      title={copy.title}
    />
  )
}
