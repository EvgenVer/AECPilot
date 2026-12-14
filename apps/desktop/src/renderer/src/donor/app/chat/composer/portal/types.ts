/**
 * Vendored from Hermes Desktop — do not refactor. See donor/README.md.
 * Source:  apps/desktop/src/app/chat/composer/portal/types.ts
 * Commit:  0d1146454c1f98757ec420f14ab480c29dc8367e (v1.0.3)
 * License: MIT — Copyright (c) 2025 Nous Research (LICENSE.donor)
 * Edits:
 *   [3] `PortalComposerProps` drops `autoSpeak`, `conversation`, `onStartConversation`
 *       and `onToggleAutoSpeak` — the voice conversation and spoken replies are SPEC
 *       HX19 (owner decision 2026-10-07); `PortalConversation` stays for the voice strip
 * (no other edits)
 */
import type { ReadableAtom } from 'nanostores'
import type { ReactNode, RefObject } from 'react'

import type { ComposerAttachment } from '@/store/composer'
import type { QueuedPromptEntry } from '@/store/composer-queue'

import type { ConversationStatus } from '../hooks/use-voice-conversation'
import type { ChatBarState, VoiceActivityState, VoiceStatus } from '../types'

/** The redesign composer's whole surface. Classic keeps its own tree and never reads this. */
export interface PortalComposerProps {
  announce: (text: string) => void
  attachments: ComposerAttachment[]
  busy: boolean
  canSteer: boolean
  canSubmit: boolean
  cardWaiting?: boolean
  /** True while an IME owns the editor: its uncommitted preedit must not be covered. */
  composing: boolean
  dictation: PortalDictation
  disabled: boolean
  editorRef: RefObject<HTMLDivElement | null>
  hasComposerPayload: boolean
  /** The visible editor and its directive state, built by ChatBar. */
  input: ReactNode
  model: ChatBarState['model']
  onDictate: () => void
  onInsertText: (text: string) => void
  onOpenUrlDialog: () => void
  onPickFiles?: () => void
  onPickFilesOrPhotos?: () => void
  onPickFolders?: () => void
  onPickImages?: () => void
  onQueue: () => void
  onRemoveAttachment?: (id: string) => void
  onSteer?: () => void
  onStop: () => void
  profile?: null | string
  /** The one polite region, owned above both composer bodies so the Stop/Esc halt can write to it. */
  region: ReactNode
  queuedPrompts: QueuedPromptEntry[]
  /** True when the status drawer above the card already lists the queue, so the card must not
   *  repeat it (HADESK-378 #16). */
  queuedOverlapsDrawer?: boolean
  /** Resets the cycling placeholder for a fresh draft / another chat. */
  scopeKey: string
  hideModelPill?: boolean
}

export interface PortalConversation {
  active: boolean
  levelStore: ReadableAtom<number>
  muted: boolean
  onEnd: () => void
  onStart: () => void
  onStopTurn: () => void
  onToggleMute: () => void
  status: ConversationStatus
}

export interface PortalDictation {
  activity: VoiceActivityState
  cancel: () => void
  /** Stop and transcribe into the draft. */
  stop: () => void
  status: VoiceStatus
  stopAndSend: () => void
}
