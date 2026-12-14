/**
 * Vendored from Hermes Desktop — do not refactor. See donor/README.md.
 * Source:  apps/desktop/src/app/profiles/unfinished-deletes.tsx
 * Commit:  0d1146454c1f98757ec420f14ab480c29dc8367e (v1.0.3)
 * License: MIT — Copyright (c) 2025 Nous Research (LICENSE.donor)
 * Edits: none
 */
import { useStore } from '@nanostores/react'

import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { useI18n } from '@/i18n'
import { AlertTriangle } from '@/lib/icons'
import { cn } from '@/lib/utils'
import { $unfinishedProfileDeletes } from '@/store/profile'

/** Profiles whose delete did not finish: the list hides them, but their files remain. The backend's
 *  message names the CLI command that finishes the delete or keeps the profile. */
export function UnfinishedDeletesNotice({ className }: { className?: string }) {
  const { t } = useI18n()
  const unfinished = useStore($unfinishedProfileDeletes)

  if (unfinished.length === 0) {
    return null
  }

  return (
    <div className={cn('grid gap-1.5', className)}>
      {unfinished.map(entry => (
        <Alert className="gap-x-2 px-2.5 py-2 text-xs" key={entry.name} role="status" variant="warning">
          <AlertTriangle />
          {/* Names run to 64 characters and the rail is 13rem: wrap, never clamp. */}
          <AlertTitle className="line-clamp-none break-words">
            {entry.name} · {t.profiles.unfinishedDelete}
          </AlertTitle>
          <AlertDescription className="break-words">{entry.message}</AlertDescription>
        </Alert>
      ))}
    </div>
  )
}
