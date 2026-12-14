/**
 * Vendored from Hermes Desktop — do not refactor. See donor/README.md.
 * Source:  apps/desktop/src/app/agent-settings/default-agent.ts
 * Commit:  0d1146454c1f98757ec420f14ab480c29dc8367e (v1.0.3)
 * License: MIT — Copyright (c) 2025 Nous Research (LICENSE.donor)
 * Edits: none
 */
import { LOCAL_CONNECTION_ID } from '@hermes/shared'
import { useStore } from '@nanostores/react'
import { useState } from 'react'

import type { DesktopProfileRoute } from '@/global'
import { useI18n } from '@/i18n'
import { hostHas } from '@/lib/host-capabilities'
import { $connectionsRegistry } from '@/store/connection-registry-state'
import { $defaultProfileRoute, setDefaultProfile } from '@/store/default-profile'
import { notify, notifyError } from '@/store/notifications'
import type { ProfileInfo } from '@/types/hermes'

import { settingsScopeLabel } from '../settings/profile-scope'

import type { AgentSettingsOwner } from './data'
import { agentMachine } from './landing'

export interface DefaultAgentTarget {
  connectionId?: null | string
  profile: string
}

export function isDefaultAgent(
  agent: DefaultAgentTarget,
  defaultRoute: DesktopProfileRoute | null,
  fallback: { connectionId?: null | string; profile?: null | string }
): boolean {
  if (defaultRoute) {
    return (
      defaultRoute.profile === agent.profile &&
      agentMachine(defaultRoute.connectionId) === agentMachine(agent.connectionId)
    )
  }

  return Boolean(
    fallback.profile &&
    agent.profile === fallback.profile &&
    agentMachine(agent.connectionId) === agentMachine(fallback.connectionId)
  )
}

export function useIsDefaultAgent(owner: AgentSettingsOwner, profile?: ProfileInfo): boolean {
  const defaultRoute = useStore($defaultProfileRoute)
  const registry = useStore($connectionsRegistry)
  const fallbackMachine = registry?.primary ?? LOCAL_CONNECTION_ID

  return isDefaultAgent(
    owner,
    defaultRoute,
    profile?.is_default ? { connectionId: fallbackMachine, profile: owner.profile } : {}
  )
}

/** The owner's default-agent state and the one write that changes it. There is no "unset": another
 *  agent becoming the default is the only way off, so callers render a set-only control. */
export function useDefaultAgent(owner: AgentSettingsOwner, profile?: ProfileInfo) {
  const { t } = useI18n()
  const [saving, setSaving] = useState(false)
  const route = { connectionId: owner.connectionId ?? null, profile: owner.profile }
  const isDefault = useIsDefaultAgent(owner, profile)

  const canSetDefault =
    Boolean(window.hermesDesktop?.profile?.setDefault) &&
    (!hostHas('servingOriginConnection') || !route.connectionId || route.connectionId === LOCAL_CONNECTION_ID)

  async function makeDefault() {
    setSaving(true)

    try {
      await setDefaultProfile(route)
      notify({
        kind: 'success',
        title: t.profiles.defaultSet(profile ? settingsScopeLabel(profile) : owner.profile),
        message: t.profiles.defaultDescription
      })
    } catch (error) {
      notifyError(error, t.profiles.failedSetDefault)
    } finally {
      setSaving(false)
    }
  }

  return { canSetDefault, isDefault, makeDefault, saving }
}
