/**
 * Vendored from Hermes Desktop — do not refactor. See donor/README.md.
 * Source:  apps/desktop/src/app/contrib/front-chat.ts
 * Commit:  d8778557d325ba4ad5c7da02ec9717c7e7b72e66 (v1.1.2)
 * License: MIT — Copyright (c) 2025 Nous Research (LICENSE.donor)
 * Edits: none
 */
import type { SubmitTextOptions } from '@/app/session/hooks/use-prompt-actions/utils'
import { $selectedStoredSessionId } from '@/store/session'
import { $focusedStoredSessionId } from '@/store/session-focus'
import { $focusedRuntimeId, sessionTileDelegate } from '@/store/session-states'

type SubmitText = (text: string, options?: SubmitTextOptions) => Promise<boolean>

/**
 * Point the main pane's `submitText` at the chat in FRONT, for prompts typed outside any chat (Quick Entry,
 * the popped-out pet). Called bare, `submitText` means the first tab, whichever tab the user is looking at.
 */
export function submitToFrontChat(submitText: SubmitText): SubmitText {
  return async (text, options) => {
    const storedSessionId = $focusedStoredSessionId.get()

    if (!storedSessionId || storedSessionId === $selectedStoredSessionId.get()) {
      return submitText(text, options)
    }

    // A tab still loading has no runtime yet; bind it, or a slash command would run in the first tab.
    const sessionId = $focusedRuntimeId.get() ?? (await sessionTileDelegate()?.resumeTile(storedSessionId))

    // Omitted attachments would take the files staged in the first tab's composer.
    return submitText(text, { attachments: [], ...options, sessionId, storedSessionId })
  }
}
