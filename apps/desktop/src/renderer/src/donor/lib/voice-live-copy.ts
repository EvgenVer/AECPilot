/**
 * Vendored from Hermes Desktop — do not refactor. See donor/README.md.
 * Source:  apps/desktop/src/lib/voice-live-copy.ts
 * Commit:  0d1146454c1f98757ec420f14ab480c29dc8367e (v1.0.3)
 * License: MIT — Copyright (c) 2025 Nous Research (LICENSE.donor)
 * Edits: none
 */
import type { Translations } from '@/i18n'

import { isLiveEngineMode, type LiveEngineMode, type VoiceChatMode } from './voice-live'

type ComposerCopy = Translations['composer']

/** Each engine's menu row, short name and missing-key hint (the composer menu and Voice settings). */
export const ENGINE_COPY: Record<
  LiveEngineMode,
  (c: ComposerCopy) => { label: string; needsKey: string; short: string }
> = {
  'elevenlabs-live': c => ({
    label: c.voiceEngineElevenLabsLive,
    needsKey: c.voiceEngineElevenLabsLiveNeedsKey,
    short: c.voiceEngineElevenLabsLiveShort
  }),
  'gemini-live': c => ({
    label: c.voiceEngineGeminiLive,
    needsKey: c.voiceEngineGeminiLiveNeedsKey,
    short: c.voiceEngineGeminiLiveShort
  }),
  'gpt-live': c => ({ label: c.voiceEngineLive, needsKey: c.voiceEngineLiveNeedsKey, short: c.voiceEngineLiveShort }),
  'grok-live': c => ({
    label: c.voiceEngineGrokLive,
    needsKey: c.voiceEngineGrokLiveNeedsKey,
    short: c.voiceEngineGrokLiveShort
  })
}

export function engineShortName(c: ComposerCopy, mode: Exclude<VoiceChatMode, 'auto'>): string {
  return isLiveEngineMode(mode) ? ENGINE_COPY[mode](c).short : c.voiceEngineChainedShort
}
