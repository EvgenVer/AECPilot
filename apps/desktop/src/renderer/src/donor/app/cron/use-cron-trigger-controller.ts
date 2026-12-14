/**
 * Vendored from Hermes Desktop — do not refactor. See donor/README.md.
 * Source:  apps/desktop/src/app/cron/use-cron-trigger-controller.ts
 * Commit:  0d1146454c1f98757ec420f14ab480c29dc8367e (v1.0.3)
 * License: MIT — Copyright (c) 2025 Nous Research (LICENSE.donor)
 * Edits: none
 */
import { createCronTriggerController, type CronTriggerController } from '@hermes/shared'
import { useEffect, useRef, useState } from 'react'

/** The Run-now controller for a surface's lifetime, and which jobs it is triggering right now. The
 *  ref is null once the surface unmounts, so a request that settles later can tell it is orphaned. */
export function useCronTriggerController() {
  const [triggeringJobKeys, setTriggeringJobKeys] = useState<ReadonlySet<string>>(() => new Set())
  const triggerControllerRef = useRef<CronTriggerController | null>(null)

  // eslint-disable-next-line hermes-desktop/no-atom-mirrored-ref -- controller mount identity, not an atom mirror
  useEffect(() => {
    const controller = createCronTriggerController((key, running) => {
      if (triggerControllerRef.current !== controller) {
        return
      }

      setTriggeringJobKeys(current => {
        const next = new Set(current)

        if (running) {
          next.add(key)
        } else {
          next.delete(key)
        }

        return next
      })
    })

    triggerControllerRef.current = controller

    return () => {
      triggerControllerRef.current = null
    }
  }, [])

  return { triggerControllerRef, triggeringJobKeys }
}
