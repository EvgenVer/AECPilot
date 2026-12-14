/**
 * Vendored from Hermes Desktop — do not refactor. See donor/README.md.
 * Source:  apps/desktop/src/app/chat/composer/hooks/use-surface-dictation.ts
 * Commit:  0d1146454c1f98757ec420f14ab480c29dc8367e (v1.0.3)
 * License: MIT — Copyright (c) 2025 Nous Research (LICENSE.donor)
 * Edits:
 *   [1] starting a dictation goes through our gate first (`aec/dictation`), as in the
 *       composer: consent to download the local model, and the microphone only on a
 *       press (SPEC UR49)
 * (no other edits)
 */
import { useDictationGate } from '../../../../../aec/dictation/use-dictation-gate'
import { transcribeVoiceClip } from '../transcribe-voice-clip'
import type { VoiceActivityState, VoiceStatus } from '../types'

import { useVoiceRecorder } from './use-voice-recorder'

export interface SurfaceDictation {
  /** Live state for the recording strip (status, elapsed time, waveform levels, partial text). */
  activity: VoiceActivityState
  /** Dismiss the take without transcribing it. */
  cancel: () => void
  /** Start dictating, or stop and transcribe the take in progress. */
  dictate: () => void
  /** Stop and hand the transcript to `onTranscriptAndSend` (to `onTranscript` when there is none). */
  stopAndSend: () => void
  status: VoiceStatus
}

/**
 * Push-to-talk dictation for a text field outside the chat composer (a plugin's input): the
 * composer's own recorder (mic, live STT, warm-up lease) and a session tile's transcription
 * ladder. The settled transcript goes to `onTranscript`, the way a chat's dictation goes to its
 * draft; pair it with `PortalDictationStrip` so the open mic is always visible.
 */
export function useSurfaceDictation({
  focusInput,
  onTranscript,
  onTranscriptAndSend,
  owner
}: {
  focusInput: () => void
  onTranscript: (text: string) => void
  onTranscriptAndSend?: (text: string) => void
  /** The surface's session owner: the mic warm-up, STT settings and transcription go to this
   *  connection and profile, not whichever the window has in front. */
  owner: { connectionId: null | string; profile: null | string }
}): SurfaceDictation {
  const { cancel, dictate, stopAndSend, voiceActivityState, voiceStatus } = useVoiceRecorder({
    focusInput,
    onTranscribeAudio: transcribeVoiceClip,
    onTranscript,
    // Without a send of its own, ↑ still keeps the words: they land like a plain stop.
    onTranscriptAndSend: onTranscriptAndSend ?? (text => text.trim() && onTranscript(text)),
    owner
  })

  // EDIT [1]: the press goes through our gate (SPEC UR49), as the composer's does.
  const gated = useDictationGate(dictate, voiceStatus)

  return { activity: voiceActivityState, cancel, dictate: gated, status: voiceStatus, stopAndSend }
}
