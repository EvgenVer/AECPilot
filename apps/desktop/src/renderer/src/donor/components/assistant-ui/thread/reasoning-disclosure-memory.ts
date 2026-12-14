/**
 * Vendored from Hermes Desktop — do not refactor. See donor/README.md.
 * Source:  apps/desktop/src/components/assistant-ui/thread/reasoning-disclosure-memory.ts
 * Commit:  0d1146454c1f98757ec420f14ab480c29dc8367e (v1.0.3)
 * License: MIT — Copyright (c) 2025 Nous Research (LICENSE.donor)
 * Edits: none
 */
// What a reasoning disclosure showed, kept by its block key so a remount keeps it.
// Settling re-reads a turn under its stored ids, which remounts each message: a
// preview that was open while the block streamed must stay open, and one the reader
// opened or closed must stay that way, or the text above them changes height.
interface DisclosureMemory {
  sawLivePreview: boolean
  userOpen: boolean | null
}

const MAX_TRACKED_BLOCKS = 2048
const memory = new Map<string, DisclosureMemory>()

export function rememberedDisclosure(key: string): DisclosureMemory {
  return memory.get(key) ?? { sawLivePreview: false, userOpen: null }
}

export function rememberDisclosure(key: string, patch: Partial<DisclosureMemory>): void {
  const next = { ...rememberedDisclosure(key), ...patch }

  // Re-insert so the Map's order is least recently written first.
  memory.delete(key)
  memory.set(key, next)

  if (memory.size > MAX_TRACKED_BLOCKS) {
    const oldest = memory.keys().next().value

    if (oldest !== undefined) {
      memory.delete(oldest)
    }
  }
}

export function __resetReasoningDisclosureMemoryForTests(): void {
  memory.clear()
}
