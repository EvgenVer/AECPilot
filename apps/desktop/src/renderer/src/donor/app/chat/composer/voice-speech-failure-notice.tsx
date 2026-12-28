/**
 * Vendored from Hermes Desktop — do not refactor. See donor/README.md.
 * Source:  apps/desktop/src/app/chat/composer/voice-speech-failure-notice.tsx
 * Commit:  d8778557d325ba4ad5c7da02ec9717c7e7b72e66 (v1.1.2)
 * License: MIT — Copyright (c) 2025 Nous Research (LICENSE.donor)
 * Edits: none
 */
import { useStore } from '@nanostores/react'
import { useNavigate } from 'react-router'

import type { ResolvedOwner } from '@/api/client'
import { agentSettingsFullHref } from '@/app/agent-settings/settings-routes'
import { Button } from '@/components/ui/button'
import { useI18n } from '@/i18n'
import { cn } from '@/lib/utils'
import { $voiceSpeechFailure } from '@/store/voice-speech-failure'

/** Inline "can't speak replies" line for the voice pill/strip: a failed TTS rung
 *  keeps the reply as text, and this says why (a rejected key, no voice set up at
 *  all); the no-voice case carries its one-step fix, the agent's Voice settings. */
export function VoiceSpeechFailureNotice({ className }: { className?: string }) {
  const { t } = useI18n()
  const copy = t.notifications.voice
  const failure = useStore($voiceSpeechFailure)

  if (!failure) {
    return null
  }

  if (failure.reason === 'unavailable') {
    return <SpeechUnavailableNotice className={className} message={copy.speechUnavailable} owner={failure.owner} />
  }

  const provider = failure.provider ?? copy.speechProviderUnknown
  const message = failure.reason === 'key' ? copy.speechKeyRejected(provider) : copy.speechFailed(provider)

  return (
    <span
      className={cn('min-w-0 truncate text-xs text-destructive', className)}
      data-slot="voice-speech-failure"
      role="alert"
      title={`${message}\n${failure.detail}`}
    >
      {message}
    </span>
  )
}

interface SpeechUnavailableNoticeProps {
  className?: string
  message: string
  owner: ResolvedOwner
}

function SpeechUnavailableNotice({ className, message, owner }: SpeechUnavailableNoticeProps) {
  const { t } = useI18n()
  const { connectionId, profile } = owner
  const navigate = useNavigate()

  const openVoiceSettings = () =>
    void navigate(agentSettingsFullHref({ connectionId, profile: (profile || 'default').trim() || 'default' }, 'voice'))

  return (
    <span className={cn('flex min-w-0 items-center gap-1', className)} data-slot="voice-speech-failure">
      <span className="min-w-0 truncate text-xs text-destructive" role="alert">
        {message}
      </span>
      <Button
        className="shrink-0"
        data-slot="voice-speech-failure-settings"
        onClick={openVoiceSettings}
        size="xs"
        type="button"
        variant="link"
      >
        {t.composer.voiceSettings}
      </Button>
    </span>
  )
}
