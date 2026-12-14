/**
 * Vendored from Hermes Desktop — do not refactor. See donor/README.md.
 * Source:  apps/desktop/src/app/chat/composer/transcribe-voice-clip.ts
 * Commit:  0d1146454c1f98757ec420f14ab480c29dc8367e (v1.0.3)
 * License: MIT — Copyright (c) 2025 Nous Research (LICENSE.donor)
 * Edits:
 *   [1] the clip goes only the relay way, to the core: client-direct sends the sound from
 *       the window straight to a cloud recogniser (SPEC UR49: the sound stays with the core)
 * (no other edits)
 */
import { blobToDataUrl } from '@/app/session/hooks/use-prompt-actions/utils'
import { type ResolvedOwner, transcribeAudio } from '@/hermes'

/** One dictation clip to text for a surface with no transcription of its own
 *  (a session tile, a plugin's text field): client-direct first (the profile's
 *  own STT provider, no gateway audio hop), the gateway relay when the provider
 *  is not client-callable. Same ladder as the main composer's
 *  `transcribeVoiceAudio`. `owner` is the recording's owner, resolved when its
 *  mic opened. */
export async function transcribeVoiceClip(audio: Blob, owner?: ResolvedOwner): Promise<string> {
  // EDIT [1]: no client-direct rung — the sound goes to the core only (SPEC UR49).
  return (await transcribeAudio(await blobToDataUrl(audio), audio.type, owner)).transcript
}
