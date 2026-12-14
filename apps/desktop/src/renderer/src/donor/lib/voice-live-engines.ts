/**
 * Vendored from Hermes Desktop — do not refactor. See donor/README.md.
 * Source:  apps/desktop/src/lib/voice-live-engines.ts
 * Commit:  0d1146454c1f98757ec420f14ab480c29dc8367e (v1.0.3)
 * License: MIT — Copyright (c) 2025 Nous Research (LICENSE.donor)
 * Edits: none
 */
import type { OwnerScope } from '@/api/client'

import { GeminiLiveSession } from './gemini-live'
import { RealtimeSocketLiveSession } from './realtime-socket-live'
import {
  type LiveEngineMode,
  type LiveHistoryMessage,
  type VoiceLiveHandlers,
  VoiceLiveSession,
  type VoiceLiveTransport
} from './voice-live'
import { prewarmLiveGrant } from './voice-live-grant'

/**
 * The live voice engines the renderer can mount, by `voice.voice_chat_mode`.
 *
 * One row per vendor adapter; every adapter implements `VoiceLiveTransport`,
 * so the conversation hook (`use-voice-live-conversation.ts`) drives GPT-Live,
 * Grok Voice and Gemini Live through the same delegation plumbing. Mirrors
 * `speech/voice/live_engines.py::LIVE_ENGINES`.
 */

interface LiveEngine {
  create: (handlers: VoiceLiveHandlers, owner: null | OwnerScope) => VoiceLiveTransport
  /** Mint the session grant ahead of the call; absent when the session cannot be made early. */
  prewarm?: (owner: null | OwnerScope, history: LiveHistoryMessage[]) => void
}

export const LIVE_ENGINES: Record<LiveEngineMode, LiveEngine> = {
  'elevenlabs-live': {
    create: (handlers, owner) => new RealtimeSocketLiveSession('elevenlabs-live', handlers, owner),
    prewarm: (owner, history) => prewarmLiveGrant('elevenlabs-live', owner, history)
  },
  'gemini-live': {
    create: (handlers, owner) => new GeminiLiveSession(handlers, owner),
    prewarm: (owner, history) => prewarmLiveGrant('gemini-live', owner, history)
  },
  // Its session is created from the call's own WebRTC offer, and creating it starts billing.
  'gpt-live': { create: (handlers, owner) => new VoiceLiveSession(handlers, owner) },
  'grok-live': {
    create: (handlers, owner) => new RealtimeSocketLiveSession('grok-live', handlers, owner),
    prewarm: (owner, history) => prewarmLiveGrant('grok-live', owner, history)
  }
}
