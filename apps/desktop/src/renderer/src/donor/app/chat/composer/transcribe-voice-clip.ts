/**
 * Vendored from Hermes Desktop — do not refactor. See donor/README.md.
 * Source:  apps/desktop/src/app/chat/composer/transcribe-voice-clip.ts
 * Commit:  d8778557d325ba4ad5c7da02ec9717c7e7b72e66 (v1.1.2)
 * License: MIT — Copyright (c) 2025 Nous Research (LICENSE.donor)
 * Edits:
 *   [1] the clip goes only the relay way, to the core: client-direct sends the sound from
 *       the window straight to a cloud recogniser (SPEC UR49: the sound stays with the core)
 * (no other edits)
 */
import { blobToDataUrl } from '@/app/session/hooks/use-prompt-actions/utils'
import { type ResolvedOwner, transcribeAudio } from '@/hermes'
import { assertOwnerSttEnabled } from '@/lib/stt-gate'

/** One dictation clip to text for a surface with no transcription of its own
 *  (a session tile, a plugin's text field): client-direct first (the profile's
 *  own STT provider, no gateway audio hop), the gateway relay when the provider
 *  is not client-callable. Same ladder as the main composer's
 *  `transcribeVoiceAudio`. `owner` is the recording's owner, resolved when its
 *  mic opened; its speech-to-text switch gates the take like the composer's. */
export async function transcribeVoiceClip(audio: Blob, owner?: ResolvedOwner): Promise<string> {
  await assertOwnerSttEnabled(owner)

  // EDIT [1]: no client-direct rung — the sound goes to the core only (SPEC UR49).
  return (await transcribeAudio(await blobToDataUrl(audio), audio.type, owner)).transcript
}
