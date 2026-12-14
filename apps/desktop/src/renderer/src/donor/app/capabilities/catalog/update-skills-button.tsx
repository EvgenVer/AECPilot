/**
 * Vendored from Hermes Desktop — do not refactor. See donor/README.md.
 * Source:  apps/desktop/src/app/capabilities/catalog/update-skills-button.tsx
 * Commit:  0d1146454c1f98757ec420f14ab480c29dc8367e (v1.0.3)
 * License: MIT — Copyright (c) 2025 Nous Research (LICENSE.donor)
 * Edits: none
 */
import { Button } from '@/components/ui/button'
import { Tip } from '@/components/ui/tooltip'
import type { ProfileScope } from '@/hermes'
import { useI18n } from '@/i18n'
import { RefreshCw } from '@/lib/icons'
import { useStoreSelector } from '@/lib/use-session-slice'
import { cn } from '@/lib/utils'
import { $hubActions, UPDATE_ALL_KEY, updateHubSkills } from '@/store/hub-actions'
import { notify, notifyError } from '@/store/notifications'
import { usePortalShell } from '@/store/shell-variant'

export function UpdateSkillsButton({ profile }: { profile?: ProfileScope }) {
  const { t } = useI18n()
  const h = t.skills.hub
  const portal = usePortalShell()
  const updating = useStoreSelector($hubActions, actions => actions[UPDATE_ALL_KEY]?.running ?? false)

  const run = () => {
    notify({ kind: 'success', title: h.updateStarted, message: h.actionLog })
    void updateHubSkills(profile).catch(err => notifyError(err, h.actionFailed))
  }

  // HADESK-624: the redesigned tab row carries this as its 32px icon control.
  if (portal) {
    return (
      <Tip label={h.updateAll}>
        <Button
          aria-label={h.updateAll}
          disabled={updating}
          onClick={run}
          size="icon-sm"
          type="button"
          variant="ghost"
        >
          <RefreshCw className={cn('size-4', updating && 'animate-spin')} />
        </Button>
      </Tip>
    )
  }

  return (
    <Button disabled={updating} onClick={run} size="xs" variant="text">
      {updating ? h.updating : h.updateAll}
    </Button>
  )
}
