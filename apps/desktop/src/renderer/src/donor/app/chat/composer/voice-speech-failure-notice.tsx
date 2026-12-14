/**
 * Vendored from Hermes Desktop — do not refactor. See donor/README.md.
 * Source:  apps/desktop/src/app/chat/composer/voice-speech-failure-notice.tsx
 * Commit:  0d1146454c1f98757ec420f14ab480c29dc8367e (v1.0.3)
 * License: MIT — Copyright (c) 2025 Nous Research (LICENSE.donor)
 * Edits: none
 */
import { useStore } from '@nanostores/react'

import { useI18n } from '@/i18n'
import { cn } from '@/lib/utils'
import { $voiceSpeechFailure } from '@/store/voice-speech-failure'

/** Inline "can't speak replies" line for the voice pill/strip: a failed TTS rung
 *  keeps the reply as text, and this says why (a rejected key, ...). */
export function VoiceSpeechFailureNotice({ className }: { className?: string }) {
  const { t } = useI18n()
  const copy = t.notifications.voice
  const failure = useStore($voiceSpeechFailure)

  if (!failure) {
    return null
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
