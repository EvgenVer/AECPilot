/**
 * Vendored from Hermes Desktop — do not refactor. See donor/README.md.
 * Source:  apps/desktop/src/app/chat/composer/portal/portal-composer.tsx
 * Commit:  d8778557d325ba4ad5c7da02ec9717c7e7b72e66 (v1.1.2)
 * License: MIT — Copyright (c) 2025 Nous Research (LICENSE.donor)
 * Edits:
 *   [3] the voice conversation and spoken replies are SPEC HX19 (owner decision
 *       2026-10-07): the live voice strip, the voice options menu, the Talk entry and
 *       the conversation / auto-speak props are gone; announcements get a conversation
 *       that never starts; their voice usage metrics (`usePortalVoiceMetrics`) are not
 *       called. Dictation (mic button, strip, transcript) stays — UR49
 * (no other edits)
 */
import { useAui, useAuiState } from '@assistant-ui/react'
import { useStore } from '@nanostores/react'
import { useCallback, useEffect, useState } from 'react'

import { useSessionView } from '@/app/chat/session-view'
import { sessionCreatedThisRun } from '@/app/session/hooks/use-session-actions/created-this-run'
import { Slot as ContribSlot } from '@/contrib/react/slot'
import { useI18n } from '@/i18n'
import { iconSize, Loader2 } from '@/lib/icons'
import { cn } from '@/lib/utils'
import { isFreshDraftScope } from '@/store/composer'
import { $interfaceMode } from '@/store/interface-mode'

import { AttachmentList } from '../attachments'
import { COMPOSER_AREAS } from '../contrib'
import { ModelPill } from '../model-pill'
import { ReasoningPill } from '../reasoning-pill'
import { type ComposerScope, useComposerScope } from '../scope'

import { PortalPrimaryActions } from './portal-actions'
import { PortalAttachMenu } from './portal-attach-menu'
import { PortalDictationTranscript } from './portal-dictation-transcript'
import { PortalMicButton } from './portal-mic-button'
import { PortalMoreMenu } from './portal-more-menu'
import { PortalCyclingPlaceholder } from './portal-placeholder'
import { useAgentName } from './portal-voice-strip'
import type { PortalComposerProps } from './types'
import { usePortalAnnouncements } from './use-portal-announcements'
import { usePortalComposerExpanded } from './use-portal-composer-grown'

/** Dictation's words while it streams, then a spinner + "Transcribing" until the final transcript
 *  lands in the draft. The status region stays mounted so screen readers hear it appear. */
function DictationFeedback({ dictation }: Pick<PortalComposerProps, 'dictation'>) {
  const { t } = useI18n()
  const { activity, status } = dictation
  const pending = status === 'transcribing'

  return (
    <div className="portal-dictation-feedback" data-pending={pending ? '' : undefined}>
      {status !== 'idle' && <PortalDictationTranscript live={status === 'recording'} partial={activity.partial} />}
      <div className="portal-dictation-pending" data-slot="portal-dictation-pending" role="status">
        {pending && (
          <>
            <Loader2 aria-hidden className={cn('animate-spin', iconSize.sm)} />
            {t.composer.transcribing}
          </>
        )}
      </div>
    </div>
  )
}

/** Pure view flags, kept out of the component so its branch count stays flat. */
function composerView(state: {
  attachments: number
  composing: boolean
  dictating: boolean
  hasTypedChar: boolean
  queued: boolean
}) {
  return {
    // Dictation keeps the whole card: chips, the queued line and every control stay put.
    showAttachments: state.attachments > 0,
    // Any typed character takes the hint down, a space included, as in the classic editor
    // (`markEditorEmptiness`); only line breaks, which the editor's scaffolding can leave in an
    // emptied draft, keep it. An IME keeps its preedit in the editor before committing it to
    // composer state, so the text stays empty the whole time; the cycling headline must not
    // paint over that text either (#164399).
    showPlaceholder: !state.hasTypedChar && !state.dictating && !state.composing,
    showQueued: state.queued
  }
}

/** The chat's actual owner: a Bot chat's scope names it even while the active profile differs. */
function composerOwner(scope: ComposerScope, profile?: null | string) {
  return { connectionId: scope.connectionId ?? null, profile: scope.profile || profile }
}

/** Rotate starter phrases only on an untouched, idle, fresh empty chat (main or new tab/split). */
function placeholderStopped(state: {
  attachments: number
  busy: boolean
  conversationActive: boolean
  dictating: boolean
  empty: boolean
  messagesEmpty: boolean
  scopeKey: string
  touched: boolean
}): boolean {
  const freshScope =
    state.scopeKey === 'new' || isFreshDraftScope(state.scopeKey) || sessionCreatedThisRun(state.scopeKey)
  const freshChat = state.messagesEmpty && freshScope

  return (
    !freshChat ||
    state.touched ||
    !state.empty ||
    state.attachments > 0 ||
    state.dictating ||
    state.conversationActive ||
    state.busy
  )
}

/**
 * Everything inside the composer card, for the redesign only. Classic never mounts it.
 *
 * The card is Yuna's grid: the queued line, the attachment chips, then one lane of
 * `add · field · tools`. Simple's `Approvals off` chip is NOT here — it renders out in
 * `ChatBar`, under the card, so the card itself is always a single 52–54px bar.
 */
export function PortalComposer(props: PortalComposerProps) {
  const {
    attachments,
    busy,
    canSteer,
    canSubmit,
    cardWaiting = false,
    composing,
    dictation,
    disabled,
    editorRef,
    hasComposerPayload,
    hideModelPill = false,
    input,
    model,
    onDictate,
    onInsertText,
    onOpenUrlDialog,
    onPickFiles,
    onPickFilesOrPhotos,
    onPickFolders,
    onPickImages,
    onQueue,
    onRemoveAttachment,
    onSteer,
    onStop,
    profile,
    queuedOverlapsDrawer = false,
    queuedPrompts,
    scopeKey
  } = props
  const { t } = useI18n()
  const c = t.composer
  const advanced = useStore($interfaceMode) === 'advanced'
  const scope = useComposerScope()
  const { connectionId: effectiveConnectionId, profile: effectiveProfile } = composerOwner(scope, profile)
  const aui = useAui()
  // Subscribe only to the empty/non-empty boolean edge instead of full `composer.text` so typing
  // characters 2..N never re-renders the entire Portal composer card chrome.
  // A stray newline is not a draft: the editor's own scaffolding (and a Shift+Enter the person
  // then undid) must not keep the dictation card in its two-row shape.
  const empty = useAuiState(selector => selector.composer.text.trim().length === 0)
  const hasTypedChar = useAuiState(selector => /[^\r\n]/.test(selector.composer.text))
  // Subscribe to the per-session boolean atom instead of assistant-ui's thread selector so
  // streaming deltas (~30/s) and keystrokes never run a Proxy snapshot check here.
  const messagesEmpty = useStore(useSessionView().$messagesEmpty)
  // Track live draft length only while transcribing so idle typing never re-renders the card.
  const transcribingDraftLength = useAuiState(selector =>
    dictation.status === 'transcribing' ? selector.composer.text.length : -1
  )
  const getDraftLength = useCallback(() => aui.composer().getState().text.length, [aui])
  const grown = usePortalComposerExpanded(editorRef, attachments.length)
  const agent = useAgentName(effectiveProfile, effectiveConnectionId)
  const [touched, setTouched] = useState(false)
  const dictating = dictation.status !== 'idle'
  const { announce, region } = props

  useEffect(() => setTouched(false), [scopeKey])

  // Mount auto-focus is not a user interaction: the editor takes focus on every new chat, and
  // treating that as "touched" stopped the placeholder on its first frame. Latch only on a real
  // gesture or on a state the person caused (typing, a file, dictation, Talk, a running turn).
  useEffect(() => {
    if (attachments.length > 0 || dictating || busy) {
      setTouched(true)
    }
  }, [attachments.length, busy, dictating])

  // EDIT [3]: their wake-word / read-aloud usage metrics (`usePortalVoiceMetrics`) — SPEC HX19.

  usePortalAnnouncements({
    announce,
    agentName: agent,
    attachments,
    busy,
    // EDIT [3]: there is never a voice conversation to announce (SPEC HX19).
    conversationActive: false,
    conversationMuted: false,
    conversationStatus: 'idle',
    getDraftLength,
    transcribingDraftLength,
    voiceStatus: dictation.status
  })

  const queued = queuedPrompts[0]
  const view = composerView({ attachments: attachments.length, composing, dictating, hasTypedChar, queued: Boolean(queued) })

  // EDIT [3]: the live voice-conversation strip (`PortalVoiceStrip`) is SPEC HX19.

  return (
    <div
      className="portal-composer-body"
      data-dictating={dictating ? '' : undefined}
      data-empty={empty ? '' : undefined}
      data-expanded={grown || dictating ? '' : undefined}
      data-slot="portal-composer-body"
    >
      {view.showQueued && !queuedOverlapsDrawer && (
        <div className="portal-composer-queued" data-slot="portal-composer-queued">
          <span className="portal-composer-queued-label">{c.queuedForRun}</span>
          <span className="truncate">{queued.displayText || queued.text}</span>
        </div>
      )}
      {view.showAttachments && (
        <AttachmentList attachments={attachments} onRemove={onRemoveAttachment} portal />
      )}
      <div className="portal-composer-add flex items-center" data-slot="composer-leading-actions">
          <PortalAttachMenu
            advanced={advanced}
            disabled={disabled}
            onInsertText={onInsertText}
            onOpenUrlDialog={onOpenUrlDialog}
            onPickFiles={onPickFiles}
            onPickFilesOrPhotos={onPickFilesOrPhotos}
            onPickFolders={onPickFolders}
            onPickImages={onPickImages}
          />
          <ContribSlot area={COMPOSER_AREAS.leading} />
        </div>
      <div
        className={cn('portal-composer-field')}
        onInputCapture={() => setTouched(true)}
        onKeyDownCapture={() => setTouched(true)}
        onPointerDownCapture={() => setTouched(true)}
      >
        {input}
        <PortalCyclingPlaceholder
          agent={agent}
          scopeKey={scopeKey}
          stopped={placeholderStopped({
            attachments: attachments.length,
            busy,
            conversationActive: false,
            dictating,
            empty,
            messagesEmpty,
            scopeKey,
            touched
          })}
          visible={view.showPlaceholder}
        />
      </div>
      {/* Dictation on: the words stream in under the draft as they are spoken, and stay until the
          transcript takes their place in it (dictation off). Every control stays where it was. */}
      <DictationFeedback dictation={dictation} />
        <div className="portal-composer-tools" data-slot="composer-tools">
          {!hideModelPill && (
            <div className="portal-composer-model" data-slot="portal-composer-model-slot">
              <ModelPill disabled={disabled} model={model} />
              <ReasoningPill disabled={disabled} model={model} />
            </div>
          )}
          {/* Mic · `…` · primary move as one unit: when the lane wraps, the model pill keeps a line
              of its own instead of stranding Send under it. */}
          <div className="portal-composer-actions">
            <div className="portal-composer-voice" data-slot="portal-composer-voice">
              <PortalMicButton
                disabled={disabled}
                levelStore={dictation.activity.levelStore}
                onDictate={() => {
                  setTouched(true)
                  onDictate()
                }}
                status={dictation.status}
              />
              {/* EDIT [3]: the voice options menu (wake word, spoken replies, voice settings) is SPEC HX19. */}
            </div>
            <div className="portal-composer-more-slot">
              <PortalMoreMenu disabled={disabled} model={model} />
            </div>
            <div className="portal-composer-trail flex items-center" data-slot="composer-trailing-actions">
              <ContribSlot area={COMPOSER_AREAS.actions} />
              <PortalPrimaryActions
                busy={busy}
                canSteer={canSteer}
                canSubmit={canSubmit}
                cardWaiting={cardWaiting}
                disabled={disabled}
                hasComposerPayload={hasComposerPayload}
                onQueue={onQueue}
                onSteer={onSteer}
                onStop={onStop}
              />
            </div>
          </div>
        </div>
      <ContribSlot area={COMPOSER_AREAS.bottom} />
      {region}
    </div>
  )
}
