/**
 * Vendored from Hermes Desktop — do not refactor. See donor/README.md.
 * Source:  apps/desktop/src/app/session/routed-draft-owner.ts
 * Commit:  0d1146454c1f98757ec420f14ab480c29dc8367e (v1.0.3)
 * License: MIT — Copyright (c) 2025 Nous Research (LICENSE.donor)
 * Edits:
 *   [2] their inline English strings → our catalog (`aecLit`, task T124)
 * (no other edits)
 */
import { LOCAL_CONNECTION_ID } from '@hermes/shared'

import type { ParsedSessionRouteOwner } from '@/app/routes'
import { beginProfilePick } from '@/store/default-profile'
import {
  $committedDraftOwner,
  $pendingDraftPickIntent,
  hasPendingDraftPick,
  noteCommittedDraftOwner
} from '@/store/draft-url-sync'
import { activeGatewayConnectionId } from '@/store/gateway'
import { notifyError } from '@/store/notifications'
import {
  $activeGatewayProfile,
  $freshSessionRequest,
  $gatewaySwapTarget,
  $newChatProfile,
  $newChatRoute,
  currentNewChatIntent,
  ensureGatewayAgent,
  normalizeProfileKey,
  pinNewChatRoute,
  subscribeNewChatIntent
} from '@/store/profile'
import { $profileSwitchPending } from '@/store/profile-switch-state'
import { exitProjectScope } from '@/store/project-scope'
import { $activeSessionId, $freshDraftKey, $selectedStoredSessionId } from '@/store/session'
import { aecLit } from '../../../shared/i18n/donor-literals'

function matchesOwner(
  route: null | { connectionId: string; profile: string; targetProfile?: string },
  owner: ParsedSessionRouteOwner
): boolean {
  if (!route) {
    return false
  }

  return (
    route.connectionId === owner.connectionId &&
    normalizeProfileKey(route.targetProfile ?? route.profile) === normalizeProfileKey(owner.profile)
  )
}

export function isRoutedDraftOwnerActive(owner: ParsedSessionRouteOwner): boolean {
  const pinned = $newChatRoute.get()

  return (
    (!pinned || matchesOwner(pinned, owner)) &&
    activeGatewayConnectionId() === owner.connectionId &&
    normalizeProfileKey($activeGatewayProfile.get()) === normalizeProfileKey(owner.profile) &&
    $gatewaySwapTarget.get() === null
  )
}

export function isRoutedDraftSupersededByPick(owner: ParsedSessionRouteOwner): boolean {
  const intent = currentNewChatIntent()

  if (hasPendingDraftPick(intent)) {
    return true
  }

  const committed = $committedDraftOwner.get()

  return Boolean(committed && committed.intent === intent && !matchesOwner(committed.route, owner))
}

export interface AdoptRoutedNewChatOwnerOptions {
  /** Re-activate the restored preserved owner without advancing pick intent or clearing Retry state. */
  preserveFailureRetry?: boolean
}

export function adoptRoutedNewChatOwner(
  owner: ParsedSessionRouteOwner,
  options?: AdoptRoutedNewChatOwnerOptions
): void {
  const preserveFailureRetry = options?.preserveFailureRetry ?? false
  const commitPick = preserveFailureRetry ? null : beginProfilePick()
  const captured = preserveFailureRetry
    ? { connectionId: owner.connectionId.trim(), profile: normalizeProfileKey(owner.profile) }
    : pinNewChatRoute({ connectionId: owner.connectionId, profile: owner.profile })

  if (!captured.connectionId) {
    return
  }

  if (
    captured.profile !== normalizeProfileKey($activeGatewayProfile.get()) ||
    captured.connectionId !== activeGatewayConnectionId()
  ) {
    exitProjectScope()
  }

  const intent = currentNewChatIntent()
  const activation = new AbortController()
  const abort = () => activation.abort()
  const isStillCurrent = () =>
    currentNewChatIntent() === intent &&
    !$selectedStoredSessionId.get() &&
    !$activeSessionId.get() &&
    (!preserveFailureRetry || (!hasPendingDraftPick(intent) && !$profileSwitchPending.get()))
  const stopDraft = $freshDraftKey.listen(abort)
  const stopFreshRequest = $freshSessionRequest.listen(abort)
  const stopIntent = subscribeNewChatIntent(revision => {
    if (revision !== intent) {
      activation.abort()
    }
  })
  const stopRoute = $newChatRoute.listen(abort)
  const stopProfile = $newChatProfile.listen(abort)
  const stopPendingPick = preserveFailureRetry
    ? $pendingDraftPickIntent.listen(pending => {
        if (pending !== null) {
          activation.abort()
        }
      })
    : null
  const stopSwitchPending = preserveFailureRetry
    ? $profileSwitchPending.listen(pending => {
        if (pending !== null) {
          activation.abort()
        }
      })
    : null
  const stopSession = $selectedStoredSessionId.listen(sessionId => {
    if (sessionId) {
      activation.abort()
    }
  })
  const stopActiveSession = $activeSessionId.listen(sessionId => {
    if (sessionId) {
      activation.abort()
    }
  })

  void ensureGatewayAgent(captured.connectionId, captured.profile, {
    beforeActivate: isStillCurrent,
    ...(preserveFailureRetry ? { preserveFailureRetry: true } : {}),
    rejectIfNotActivated: true,
    signal: activation.signal
  })
    .then(() => {
      if (activation.signal.aborted || !isStillCurrent()) {
        return
      }

      if (!preserveFailureRetry) {
        commitPick?.()

        if (captured.connectionId === LOCAL_CONNECTION_ID) {
          noteCommittedDraftOwner(captured, intent)
        }
      }
    })
    .catch((error: unknown) => {
      if (!activation.signal.aborted && isStillCurrent()) {
        notifyError(error, aecLit('Failed to open profile "{0}"', captured.profile))
      }
    })
    .finally(() => {
      stopDraft()
      stopFreshRequest()
      stopIntent()
      stopRoute()
      stopProfile()
      stopPendingPick?.()
      stopSwitchPending?.()
      stopSession()
      stopActiveSession()
    })
}
