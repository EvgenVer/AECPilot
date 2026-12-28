/**
 * Vendored from Hermes Desktop — do not refactor. See donor/README.md.
 * Source:  apps/desktop/src/components/remote-setup/first-run.tsx
 * Commit:  d8778557d325ba4ad5c7da02ec9717c7e7b72e66 (v1.1.2)
 * License: MIT — Copyright (c) 2025 Nous Research (LICENSE.donor)
 * Edits:
 *   [4] dropped the sign-in to their cloud and the welcome of their «Light» build, which
 *       has no local core (SPEC HX3, HX4)
 * (no other edits)
 */
import { useState } from 'react'
import type { ReactElement } from 'react'
import { createPortal } from 'react-dom'

import { BrandMark } from '@/components/brand-mark'
import { Button } from '@/components/ui/button'
import { useI18n } from '@/i18n'
import { Loader2 } from '@/lib/icons'
import { isMainWindow, reloadWithoutLaunchRoute } from '@/store/windows'

import { RemoteSetupFields } from './fields'
import { useRemoteSetup } from './use-remote-setup'

interface FirstRunRemoteSetupProps {
  allowPortal?: boolean
  onBack: () => void
}

// Electron reconnects only the main window after an apply; any other still names its old gateway.
const finishFor = (close: () => void) => (isMainWindow() ? close : reloadWithoutLaunchRoute)

export function FirstRunRemoteSetup({ onBack }: FirstRunRemoteSetupProps): ReactElement {
  const { t } = useI18n()
  const copy = t.install
  const setup = useRemoteSetup({ host: 'first-run' })
  const [applying, setApplying] = useState<boolean>(false)
  const [error, setError] = useState<string | null>(null)

  const finish = finishFor(onBack)

  const apply = async (): Promise<void> => {
    if (!setup.canCommit || applying) {
      return
    }

    setApplying(true)
    setError(null)

    try {
      await window.hermesDesktop.applyConnectionConfig(setup.payload)
      finish()
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err || t.settings.gateway.applyFailed))
    } finally {
      setApplying(false)
    }
  }

  const size = 'sm'
  const fields = (
    <>
      <div>
        <RemoteSetupFields disabled={applying} setup={setup} />
        {error ? <div className="mt-3 text-sm text-destructive">{error}</div> : null}
      </div>
      <div className="mt-7 flex flex-wrap items-center justify-between gap-3">
        <Button disabled={applying} onClick={onBack} size={size} variant="ghost">
          {copy.backToSetup}
        </Button>
        <div className="flex flex-wrap items-center justify-end gap-2">
          <Button
            disabled={setup.testing || applying || !setup.canTest}
            onClick={() => void setup.test()}
            size={size}
            variant="secondary"
          >
            {setup.testing ? <Loader2 className="animate-spin" /> : null}
            {copy.testConnection}
          </Button>
          <Button disabled={applying || !setup.canCommit} onClick={() => void apply()} size={size}>
            {applying ? <Loader2 className="animate-spin" /> : null}
            {copy.applyRemote}
          </Button>
        </div>
      </div>
    </>
  )

  // Keep the setup stage and its portaled account menu together above the modal shield.
  return createPortal(
    <div
      className="fixed inset-0 z-(--z-setup) flex items-center justify-center bg-background/90 p-4 backdrop-blur-md"
      data-modal-inert=""
    >
      <div className="flex max-h-full w-full max-w-xl flex-col overflow-auto rounded-xl border border-(--stroke-nous) bg-card p-8 shadow-nous">
        <div className="flex items-start gap-4">
          <BrandMark className="size-11 shrink-0" />
          <div className="min-w-0">
            <h2 className="text-xl font-semibold tracking-tight">{copy.remoteSetupTitle}</h2>
            <p className="mt-1.5 text-sm text-muted-foreground">{copy.remoteSetupDesc}</p>
          </div>
        </div>
        <div className="mt-6">
          {fields}
        </div>
      </div>
    </div>,
    document.body
  )
}
