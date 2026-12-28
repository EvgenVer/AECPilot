/**
 * Vendored from Hermes Desktop — do not refactor. See donor/README.md.
 * Source:  apps/desktop/src/store/voice-speech-failure.ts
 * Commit:  d8778557d325ba4ad5c7da02ec9717c7e7b72e66 (v1.1.2)
 * License: MIT — Copyright (c) 2025 Nous Research (LICENSE.donor)
 * Edits: none
 */
import { atom } from 'nanostores'

import type { ResolvedOwner } from '@/api/client'

/** Why the current voice conversation's replies are not being spoken. */
interface SpeechFailureDetail {
  /** Display name of the TTS provider that failed, when known. */
  provider: null | string
  detail: string
}

/** A rejected key (HTTP 401/403) or other playback failure names the provider. Only a
 *  call with no usable voice offers a settings link, scoped to the owner at call start. */
export type VoiceSpeechFailure = SpeechFailureDetail &
  ({ reason: 'key' | 'other' } | { reason: 'unavailable'; owner: ResolvedOwner })

/** Set by any TTS rung that fails during a voice turn; cleared once reply audio plays again. */
export const $voiceSpeechFailure = atom<null | VoiceSpeechFailure>(null)
