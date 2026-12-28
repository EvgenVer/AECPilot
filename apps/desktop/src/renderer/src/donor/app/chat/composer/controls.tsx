/**
 * Vendored from Hermes Desktop — do not refactor. See donor/README.md.
 * Source:  apps/desktop/src/app/chat/composer/controls.tsx
 * Commit:  d8778557d325ba4ad5c7da02ec9717c7e7b72e66 (v1.1.2)
 * License: MIT — Copyright (c) 2025 Nous Research (LICENSE.donor)
 * Edits:
 *   [5] their product name in the wake-word fallback → ours (SPEC C12)
 *   [3] dropped the voice-conversation pill, the "start voice chat" primary button
 *       and the auto-speak toggle — SPEC HX19 (owner decision 2026-09-08); the
 *       per-answer "read aloud" button lives on the message, not here. At
 *       v2026.9.14 the button became `./start-voice-button` (live voice, OpenAI
 *       Realtime) — same surface, same [3]: not imported, not rendered (2026-09-15)
 *       The dictation mic (fan and folded menu) is back since UR49 (T59), without
 *       the props of what stays dropped
 * (no other edits)
 */
import { useStore } from '@nanostores/react'
import type { MutableRefObject } from 'react'

import { Button } from '@/components/ui/button'
import { Codicon } from '@/components/ui/codicon'
import { Tip, TipKeybindLabel } from '@/components/ui/tooltip'
import { useI18n } from '@/i18n'
import { triggerHaptic } from '@/lib/haptics'
import { hostHas } from '@/lib/host-capabilities'
import { Ear, EarOff, iconSize, Layers3 } from '@/lib/icons'
import { cn } from '@/lib/utils'
import { recordAction } from '@/store/desktop-metrics'
import { $hudMode, closeHud, resetHudLayout } from '@/store/hud'
import { $signUpRequired } from '@/store/visitor-access'
import { $wakeWord, toggleWakeWord } from '@/store/wake-word'

import { ComposerSignUpLink } from '../../discovery/sign-up-link'

import {
  type CompactControlsSheetState,
  ComposerCompactControlsSheet,
  ComposerCompactControlsTrigger
} from './compact-controls-sheet'
import { ACTIVE_ICON_BTN, GHOST_ICON_BTN, PRIMARY_ICON_BTN } from './control-classes'
import { ModelPill } from './model-pill'
import { sendButtonDisabled } from './paused-reply'
import { ReasoningPill } from './reasoning-pill'
import { useTouchSendTap } from './touch-send-tap'
import type { ChatBarState, VoiceStatus } from './types'
import { VoiceFan } from './voice-fan'
import { VoiceMenu } from './voice-menu'
import { ComposerWorkspaceControls } from './workspace-controls'
// Re-exported: `context-menu.tsx` and other row neighbours have always reached
// for these here, and the row is where they read as belonging.
export { ACTIVE_ICON_BTN, GHOST_ICON_BTN, ICON_BTN, PRIMARY_ICON_BTN } from './control-classes'

// iOS fires mousedown after touchend, and its default blurs the editor before
// submit runs. The browser-hosted Desktop keeps focus where it was so a send
// leaves the keyboard as it was. Native Desktop keeps the press's blur, which
// closes an open completion list and clears a composition the IME never ended.
const keepEditorFocus = (event: { preventDefault: () => void }) => {
  if (hostHas('keepFocusOnPress')) {
    event.preventDefault()
  }
}

export function ComposerControls({
  busy,
  busyAction,
  canSubmit,
  cardWaiting = false,
  compactModelPill = false,
  disabled,
  foldVoice = false,
  hasComposerPayload,
  hideModelPill = false,
  minimal = false,
  redesigned = false,
  sendWhileDisabled,
  state,
  voiceStatus,
  onDictate,
  onQueue,
  onSteer
}: {
  busy: boolean
  busyAction: 'interrupt' | 'steer' | 'queue' | 'stop'
  canSubmit: boolean
  /** A waiting setup card takes typed text as its answer rather than queueing it. */
  cardWaiting?: boolean
  compactModelPill?: boolean
  disabled: boolean
  foldVoice?: boolean
  hasComposerPayload: boolean
  hideModelPill?: boolean
  minimal?: boolean
  redesigned?: boolean
  /** Send stays usable while `disabled`: a send now is held in the queue (a reply paused for its continuation). */
  sendWhileDisabled?: boolean
  state: ChatBarState
  voiceStatus: VoiceStatus
  onDictate: () => void
  onQueue: () => void
  onSteer?: () => void
}) {
  const { t } = useI18n()
  const c = t.composer
  const hudMode = useStore($hudMode)

  // EDIT [3]: the voice-conversation pill took the whole row here while a conversation
  // ran — the conversation is gone (SPEC HX19), so the row is always the composer's.
  const showQueueButton = queueButtonVisible(busy, busyAction, hasComposerPayload, cardWaiting)
  const sendLabel = composerSendLabel(busy && !cardWaiting, busyAction, c)

  // The HUD is a Spotlight bar a few hundred pixels wide, so the four separate
  // voice toggles fold into one menu there and leave the row to the input. A
  // narrow tile hits the same wall from the other direction and folds for the
  // same reason — same controls, same state, different budget. Below that
  // even the menu goes: at `minimal` the row is the send button and nothing
  // else, which is the one thing that must survive every width.
  const foldedVoice = redesigned || hudMode || foldVoice

  // EDIT [3]: без `autoSpeak` и разговора (SPEC HX19) — в веере и меню осталась диктовка.
  const voiceControls = foldedVoice ? (
    <VoiceMenu disabled={disabled} onDictate={onDictate} state={state} voiceStatus={voiceStatus} />
  ) : (
    // One mic in the row; hovering it fans the other voice toggles out of it.
    <VoiceFan disabled={disabled} onDictate={onDictate} state={state} voiceStatus={voiceStatus} />
  )

  // The browser host's touch-size controls can outgrow a minimal row, so there
  // they pack to the end and wrap. Native Desktop keeps main's single row.
  const browserHost = hostHas('touchSizedControls')

  return (
    <div
      className={cn(
        'flex min-w-0 shrink items-center gap-(--composer-control-gap)',
        browserHost && 'justify-end',
        redesigned && 'w-full flex-wrap'
      )}
      data-slot={redesigned ? 'composer-footer-controls' : undefined}
      style={{ flexWrap: browserHost && minimal ? 'wrap' : undefined }}
    >
      {minimal && !redesigned ? null : (
        <>
          {/* The redesign lifts the model to its own row; the HUD is one bar, so it stays here. */}
          {(redesigned && !hudMode) || hideModelPill ? null : (
            <>
              <ModelPill compact={compactModelPill} disabled={disabled} model={state.model} />
              {compactModelPill ? null : <ReasoningPill disabled={disabled} model={state.model} />}
            </>
          )}
          {voiceControls}
          {redesigned && <span className="min-w-0 flex-1" />}
        </>
      )}
      {renderSteerButton(busy, busyAction, onSteer, disabled, c.steer)}
      {showQueueButton ? (
        <Tip label={<TipKeybindLabel actionId="composer.queue" text={c.queueMessage} />} placement="control">
          <Button
            aria-label={c.queueMessage}
            className={GHOST_ICON_BTN}
            disabled={disabled}
            onClick={onQueue}
            onMouseDown={keepEditorFocus}
            size="icon"
            type="button"
            variant="ghost"
          >
            <Layers3 className={iconSize.sm} />
          </Button>
        </Tip>
      ) : null}
      <ComposerPrimaryAction
        busy={busy}
        canSubmit={canSubmit}
        disabled={disabled}
        hasComposerPayload={hasComposerPayload}
        redesigned={redesigned}
        sendLabel={sendLabel}
        sendWhileDisabled={sendWhileDisabled}
      />
      {/* The way out of HUD mode, riding the controls row rather than floating
          above the bar. The old chip lived in a 26px transparent strip reserved
          over the composer (--hud-chip-strip), which under glass is bare
          untinted material with a hidden button in it — a band of chrome above
          the surface, paid for in every state, for a control that is invisible
          until hovered. Here it costs no reserved space and sits with the other
          things you can press. */}
      {hudMode ? <HudWindowButtons /> : null}
    </div>
  )
}

interface ComposerPrimaryActionProps {
  busy: boolean
  canSubmit: boolean
  disabled: boolean
  hasComposerPayload: boolean
  redesigned: boolean
  sendLabel: string
  sendWhileDisabled?: boolean
}

/** An active turn stops only with no payload. */
function ComposerPrimaryAction({
  busy,
  canSubmit,
  disabled,
  hasComposerPayload,
  redesigned,
  sendLabel,
  sendWhileDisabled
}: ComposerPrimaryActionProps) {
  const { t } = useI18n()
  const showStop = busy && !hasComposerPayload
  const touchSend = useTouchSendTap(() =>
    recordAction(showStop ? 'composer.cancel' : 'composer.send', 'click')
  )

  // EDIT [3]: their big "start voice chat" button stood HERE — the primary button of an
  // empty classic composer, in place of Send. The conversation is gone (SPEC HX19), so the
  // primary button is always Send or Stop.

  const label = showStop ? t.composer.stop : sendLabel

  return (
    <Tip label={<TipKeybindLabel actionId="composer.send" text={label} />} placement="control">
      <Button
        aria-label={label}
        className={redesigned ? 'composer-send-label' : PRIMARY_ICON_BTN}
        disabled={sendButtonDisabled(disabled, canSubmit, sendWhileDisabled)}
        onClick={event => {
          if (touchSend.swallowTrailingClick(event)) {
            return
          }

          recordAction(showStop ? 'composer.cancel' : 'composer.send', 'click')
        }}
        onMouseDown={keepEditorFocus}
        onPointerCancel={touchSend.onPointerCancel}
        onPointerDown={event => {
          keepEditorFocus(event)
          touchSend.onPointerDown(event)
        }}
        onPointerUp={touchSend.onPointerUp}
        size={redesigned ? 'sm' : undefined}
        type="submit"
        variant={redesigned ? 'ghost' : undefined}
      >
        {redesigned && <span className="min-w-0 truncate">{label}</span>}
        {showStop ? (
          <span className="block size-2.5 rounded-[0.1875rem] bg-current" />
        ) : (
          <Codicon name={redesigned ? 'newline' : 'arrow-up'} size={redesigned ? '1rem' : '0.875rem'} />
        )}
      </Button>
    </Tip>
  )
}

interface ComposerModelRowProps {
  busy?: boolean
  clearDraft?: () => void
  compactSheet?: CompactControlsSheetState
  cwd?: null | string
  disabled: boolean
  draftRef?: MutableRefObject<string>
  guidedChat?: boolean
  model: ChatBarState['model']
  onChangeCwd?: (cwd: string, sessionId?: string) => Promise<void>
  profile?: null | string
  redesigned: boolean
  sessionId?: null | string
}

/** The redesigned composer puts project/approval on the left and model/effort on the right above
 *  the editor. On compact viewports (< 640px), those four nowrap pills fold into one slim summary
 *  trigger opening the touch-friendly controls sheet. A visitor who must sign up has no model or
 *  workspace controls yet. */
export function ComposerModelRow({
  busy = false,
  clearDraft,
  compactSheet,
  cwd,
  disabled,
  draftRef,
  guidedChat = false,
  model,
  onChangeCwd,
  profile,
  redesigned,
  sessionId
}: ComposerModelRowProps) {
  const signUpRequired = useStore($signUpRequired)

  if (!redesigned) {
    return null
  }

  if (compactSheet?.enabled && !signUpRequired) {
    return (
      <div className="flex min-w-0 items-center" data-slot="composer-model-row">
        <ComposerCompactControlsTrigger
          cwd={cwd}
          disabled={disabled}
          model={model}
          onOpen={compactSheet.openSheet}
          profile={profile}
        />
        <ComposerCompactControlsSheet
          active={compactSheet.enabled}
          busy={busy}
          clearDraft={clearDraft}
          cwd={cwd}
          disabled={disabled}
          draftRef={draftRef}
          guidedChat={guidedChat}
          model={model}
          onChangeCwd={onChangeCwd}
          onCloseAutoFocus={compactSheet.handleCloseAutoFocus}
          onOpenChange={compactSheet.setOpen}
          onRequestOpen={compactSheet.openSheet}
          open={compactSheet.open}
          profile={profile}
          sessionId={sessionId}
        />
      </div>
    )
  }

  return (
    <div className="flex min-w-0 flex-wrap items-center gap-1" data-slot="composer-model-row">
      {!signUpRequired && (
        <ComposerWorkspaceControls
          busy={busy}
          cwd={cwd}
          disabled={disabled}
          onChangeCwd={onChangeCwd}
          profile={profile}
          sessionId={sessionId}
        />
      )}
      <span className="min-w-0 flex-1" />
      {signUpRequired ? (
        <ComposerSignUpLink />
      ) : (
        <>
          <ModelPill disabled={disabled} model={model} />
          <ReasoningPill disabled={disabled} model={model} />
        </>
      )}
    </div>
  )
}

// Queue is secondary mid-turn: never while the primary button queues/stops or a setup card waits.
function queueButtonVisible(
  busy: boolean,
  busyAction: 'interrupt' | 'steer' | 'queue' | 'stop',
  hasPayload: boolean,
  cardWaiting: boolean
): boolean {
  return busy && busyAction !== 'stop' && busyAction !== 'queue' && hasPayload && !cardWaiting
}

function composerSendLabel(
  busy: boolean,
  busyAction: 'interrupt' | 'steer' | 'queue' | 'stop',
  c: { redirect: string; queueMessage: string; send: string; steer: string; stop: string }
): string {
  return busy ? { interrupt: c.redirect, queue: c.queueMessage, steer: c.steer, stop: c.stop }[busyAction] : c.send
}

function renderSteerButton(
  busy: boolean,
  busyAction: 'interrupt' | 'steer' | 'queue' | 'stop',
  onSteer: (() => void) | undefined,
  disabled: boolean,
  label: string
) {
  return busy && busyAction !== 'steer' && onSteer ? (
    <Tip label={label}>
      <Button
        aria-label={label}
        className={GHOST_ICON_BTN}
        disabled={disabled}
        onClick={onSteer}
        size="icon"
        type="button"
        variant="ghost"
      >
        <Codicon name="debug-step-over" size="0.875rem" />
      </Button>
    </Tip>
  ) : null
}

function HudWindowButtons() {
  const { t } = useI18n()

  return (
    <>
      <Tip label={t.titlebar.resetHudLayout} placement="toolbar">
        <Button
          aria-label={t.titlebar.resetHudLayout}
          className={cn(GHOST_ICON_BTN, 'p-0')}
          onClick={resetHudLayout}
          size="icon"
          type="button"
          variant="ghost"
        >
          <Codicon name="discard" size="0.875rem" />
        </Button>
      </Tip>
      <Tip label={t.titlebar.exitHud} placement="toolbar">
        <Button
          aria-label={t.titlebar.exitHud}
          className={cn(GHOST_ICON_BTN, 'p-0')}
          onClick={closeHud}
          size="icon"
          type="button"
          variant="ghost"
        >
          <Codicon name="screen-normal" size="0.875rem" />
        </Button>
      </Tip>
    </>
  )
}

// EDIT [3]: таблички непрерывного разговора (микрофон, уровень, «закончить»)
// здесь больше нет — сам разговор снят, SPEC HX19. Вместе с ней ушёл и её
// индикатор уровня громкости.

// "Hey Hermes" wake-word toggle. ALWAYS rendered — the ear never hides. A
// user must always be able to click it to turn passive listening on; if the
// backend can't start (missing STT/TTS, deps still installing, no mic
// permission, etc.) the click surfaces the reason in the tooltip and the
// toggle stays off. States: listening (accent-highlighted), off (muted
// ear-off), and paused-for-voice (disabled while a voice conversation holds
// the mic — the one time wake genuinely must not listen). Backend refusals
// ({started:false, reason}) keep the toggle off and put the reason/hint in
// the tooltip.
function WakeWordButton({ disabled, pausedForVoice = false }: { disabled: boolean; pausedForVoice?: boolean }) {
  const { t } = useI18n()
  const c = t.composer
  const wake = useStore($wakeWord)

  const phrase = wake.phrase || 'hey pilot'

  const label = pausedForVoice
    ? c.wakeWordPausedVoice(phrase)
    : wake.listening
      ? c.wakeWordListening(phrase)
      : c.wakeWordOff(phrase)

  const tooltip = !pausedForVoice && wake.notice ? `${label} — ${wake.notice}` : label

  return (
    <Tip label={tooltip} placement="control">
      <Button
        aria-label={label}
        aria-pressed={wake.listening && !pausedForVoice}
        className={cn(GHOST_ICON_BTN, 'p-0', wake.listening && !pausedForVoice && ACTIVE_ICON_BTN)}
        disabled={disabled || pausedForVoice || wake.pending}
        onClick={() => {
          triggerHaptic(wake.listening ? 'close' : 'open')
          void toggleWakeWord()
        }}
        size="icon"
        type="button"
        variant="ghost"
      >
        {wake.listening && !pausedForVoice ? <Ear className={iconSize.sm} /> : <EarOff className={iconSize.sm} />}
      </Button>
    </Tip>
  )
}
