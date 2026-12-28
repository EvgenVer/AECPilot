/**
 * Vendored from Hermes Desktop — do not refactor. See donor/README.md.
 * Source:  apps/desktop/src/lib/prompt-image-limit.ts
 * Commit:  d8778557d325ba4ad5c7da02ec9717c7e7b72e66 (v1.1.2)
 * License: MIT — Copyright (c) 2025 Nous Research (LICENSE.donor)
 * Edits: none
 */
import { translateNow } from '@/i18n'
import type { ComposerAttachment } from '@/store/composer'
import { notify } from '@/store/notifications'

// Mirror the prompt.submit admission cap in gateway/session_ingress_media.py.
const PROMPT_IMAGE_LIMIT = 10

export function warnIfTooManyPromptImages(attachments: readonly ComposerAttachment[], canonical: boolean): boolean {
  if (!canonical) {
    return false
  }

  const imageCount = attachments.filter(
    attachment => attachment?.kind === 'image' && (attachment.path || attachment.mime)
  ).length

  if (imageCount <= PROMPT_IMAGE_LIMIT) {
    return false
  }

  notify({
    id: 'prompt-image-limit',
    kind: 'warning',
    message: translateNow('composer.imageAttachmentLimit', PROMPT_IMAGE_LIMIT)
  })

  return true
}
