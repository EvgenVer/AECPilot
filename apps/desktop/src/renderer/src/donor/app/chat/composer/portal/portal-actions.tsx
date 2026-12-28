/**
 * Vendored from Hermes Desktop — do not refactor. See donor/README.md.
 * Source:  apps/desktop/src/app/chat/composer/portal/portal-actions.tsx
 * Commit:  d8778557d325ba4ad5c7da02ec9717c7e7b72e66 (v1.1.2)
 * License: MIT — Copyright (c) 2025 Nous Research (LICENSE.donor)
 * Edits:
 *   [3] the Talk button (start a voice conversation, with its live-engine prewarm)
 *       is gone — SPEC HX19 (owner decision 2026-10-07); an empty composer shows Send
 * (no other edits)
 */
import type { MouseEvent as ReactMouseEvent, PointerEvent as ReactPointerEvent } from 'react'

import { Button } from '@/components/ui/button'
import { Codicon } from '@/components/ui/codicon'
import { Tip, TipKeybindLabel } from '@/components/ui/tooltip'
import { useI18n } from '@/i18n'
import { hostHas } from '@/lib/host-capabilities'
import { iconSize, Layers3, Square } from '@/lib/icons'
import { cn } from '@/lib/utils'
import { recordAction } from '@/store/desktop-metrics'

import { GHOST_ICON_BTN, PRIMARY_ICON_BTN } from '../control-classes'
import { sendButtonDisabled } from '../paused-reply'
import { useTouchSendTap } from '../touch-send-tap'

import { PORTAL_TIP_DELAY } from './tip'

/** Browser-hosted Desktop keeps the editor focused through a press (an iOS tap would drop the
 *  on-screen keyboard); native keeps the press's blur, which closes an open completion list. */
function keepEditorFocus(event: { preventDefault: () => void }) {
  if (hostHas('keepFocusOnPress')) {
    event.preventDefault()
  }
}

interface PortalPrimaryActionsProps {
  busy: boolean
  canSteer: boolean
  canSubmit: boolean
  cardWaiting: boolean
  disabled: boolean
  hasComposerPayload: boolean
  onQueue: () => void
  onSteer?: () => void
  onStop: () => void
}

/**
 * The right edge: one 36px primary circle (brand-blue Send ↑ while there is a payload, the
 * high-contrast Talk / Stop circle otherwise), plus the two flat icon buttons a live turn earns —
 * Queue when there is text to park, Steer where the session supports it.
 */
export function PortalPrimaryActions({
  busy,
  canSteer,
  canSubmit,
  cardWaiting,
  disabled,
  hasComposerPayload,
  onQueue,
  onSteer,
  onStop
}: PortalPrimaryActionsProps) {
  const { t } = useI18n()
  const c = t.composer

  const touchSend = useTouchSendTap(() => recordAction('composer.send', 'click'))

  // The primary slot is one React element in every state: after a touch send
  // submits, React re-renders Stop (or Talk) into the same DOM button, and the
  // trailing click would act on it. Drop that click — it belongs to the send.
  const primaryClick = (event: ReactMouseEvent<HTMLButtonElement>, act: () => void) => {
    if (touchSend.swallowTrailingClick(event)) {
      return
    }

    act()
  }

  const touchPress = {
    onPointerCancel: touchSend.onPointerCancel,
    onPointerDown: touchSend.onPointerDown,
    onPointerUp: touchSend.onPointerUp
  }

  // Only Send cancels its press default: it has the pointerup submit as a
  // fallback if the canceled press costs the click. Stop and Talk have no such
  // fallback, so their pointerdown must leave the click path untouched.
  const sendPress = {
    ...touchPress,
    onPointerDown: (event: ReactPointerEvent<HTMLButtonElement>) => {
      keepEditorFocus(event)
      touchSend.onPointerDown(event)
    }
  }

  return (
    <>
      {busy && canSteer && onSteer && (
        <Tip delayDuration={PORTAL_TIP_DELAY} hoverable label={c.steer} placement="control">
          <Button
            aria-label={c.steer}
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
      )}
      {busy && hasComposerPayload && !cardWaiting && (
        <Tip
          delayDuration={PORTAL_TIP_DELAY}
          hoverable
          label={<TipKeybindLabel actionId="composer.queue" text={c.queueMessage} />}
          placement="control"
        >
          <Button
            aria-label={c.queueMessage}
            className={cn(GHOST_ICON_BTN, 'portal-composer-queue')}
            disabled={disabled}
            onClick={onQueue}
            size="icon"
            type="button"
            variant="ghost"
          >
            <Layers3 className={iconSize.sm} />
          </Button>
        </Tip>
      )}
      {busy ? (
        <Tip delayDuration={PORTAL_TIP_DELAY} hoverable label={c.stop} placement="control">
          <Button
            aria-label={c.stop}
            className={cn(PRIMARY_ICON_BTN, 'portal-composer-stop')}
            disabled={disabled}
            onClick={event =>
              primaryClick(event, () => {
                recordAction('composer.cancel', 'click')
                onStop()
              })
            }
            onPointerCancel={touchPress.onPointerCancel}
            onPointerDown={touchPress.onPointerDown}
            onPointerUp={touchPress.onPointerUp}
            type="button"
          >
            <Square className={cn('fill-current', iconSize.sm)} />
          </Button>
        </Tip>
      ) : (
        // EDIT [3]: the Talk button (start a voice conversation) stood in the empty
        // composer's place for Send — SPEC HX19, so the primary is always Send or Stop.
        <Tip
          delayDuration={PORTAL_TIP_DELAY}
          hoverable
          label={<TipKeybindLabel actionId="composer.send" text={c.send} />}
          placement="control"
        >
          <Button
            aria-label={c.send}
            className={cn(PRIMARY_ICON_BTN, 'portal-composer-send')}
            disabled={sendButtonDisabled(disabled, canSubmit)}
            onClick={event => primaryClick(event, () => recordAction('composer.send', 'click'))}
            onMouseDown={keepEditorFocus}
            onPointerCancel={sendPress.onPointerCancel}
            onPointerDown={sendPress.onPointerDown}
            onPointerUp={sendPress.onPointerUp}
            type="submit"
          >
            <Codicon name="arrow-up" size="1rem" />
          </Button>
        </Tip>
      )}
    </>
  )
}
