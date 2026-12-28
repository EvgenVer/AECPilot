/**
 * Vendored from Hermes Desktop — do not refactor. See donor/README.md.
 * Source:  apps/desktop/src/app/gateway/hooks/same-backend-transcript.ts
 * Commit:  d8778557d325ba4ad5c7da02ec9717c7e7b72e66 (v1.1.2)
 * License: MIT — Copyright (c) 2025 Nous Research (LICENSE.donor)
 * Edits: none
 */
import type { HermesConnection } from '@/global'
import {
  $activeSessionId,
  $currentBranch,
  $currentCwd,
  $freshDraftReady,
  $messages,
  $selectedStoredSessionId,
  setActiveSessionId,
  setCurrentBranch,
  setCurrentCwdTransient,
  setFreshDraftReady,
  setMessages,
  setSelectedStoredSessionId
} from '@/store/session'
import { $sessionStates } from '@/store/session-states'

export interface OpenChatSnapshot {
  activeSessionId: null | string
  branch: string
  cwd: string
  freshDraftReady: boolean
  messages: ReturnType<typeof $messages.get>
  selectedStoredSessionId: null | string
  sessionStates: ReturnType<typeof $sessionStates.get>
}

/** The open chat exactly as it was before a gateway-switch wipe. */
export function snapshotOpenChat(): OpenChatSnapshot {
  return {
    activeSessionId: $activeSessionId.get(),
    branch: $currentBranch.get(),
    cwd: $currentCwd.get(),
    freshDraftReady: $freshDraftReady.get(),
    messages: $messages.get(),
    selectedStoredSessionId: $selectedStoredSessionId.get(),
    sessionStates: $sessionStates.get()
  }
}

/** A redial of the SAME connection+profile is not a source move: put the
 *  snapshot back so the wipe never blinks the open chat through a loader. */
export function restoreSameBackendTranscript(
  before: HermesConnection | null,
  after: HermesConnection | null,
  sameProfile: boolean,
  snapshot: OpenChatSnapshot
): boolean {
  if (!sameProfile || !before || !after) {
    return false
  }

  if (before.connectionId !== after.connectionId || before.mode !== after.mode || before.baseUrl !== after.baseUrl) {
    return false
  }

  $sessionStates.set(snapshot.sessionStates)
  setActiveSessionId(snapshot.activeSessionId)
  setSelectedStoredSessionId(snapshot.selectedStoredSessionId)
  setMessages(snapshot.messages)
  setFreshDraftReady(snapshot.freshDraftReady)
  setCurrentCwdTransient(snapshot.cwd)
  setCurrentBranch(snapshot.branch)

  return true
}
