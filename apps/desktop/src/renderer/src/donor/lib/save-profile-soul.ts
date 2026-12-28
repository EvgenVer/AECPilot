/**
 * Vendored from Hermes Desktop — do not refactor. See donor/README.md.
 * Source:  apps/desktop/src/lib/save-profile-soul.ts
 * Commit:  d8778557d325ba4ad5c7da02ec9717c7e7b72e66 (v1.1.2)
 * License: MIT — Copyright (c) 2025 Nous Research (LICENSE.donor)
 * Edits: none
 */
import type { ProfileScope } from '@/api/client'
import { getProfileSoul, updateProfileSoul } from '@/hermes'

/** Write SOUL.md only while it still holds `loaded`, the text the editor started from. Another editor, or the
 *  agent itself, may have changed it since: then nothing is written and the caller asks the user. */
export async function saveProfileSoul(
  name: string,
  content: string,
  loaded: string,
  scope?: ProfileScope
): Promise<'conflict' | 'saved'> {
  const current = (await getProfileSoul(name, scope)).content

  if (current !== loaded && current !== content) {
    return 'conflict'
  }

  await updateProfileSoul(name, content, scope)

  return 'saved'
}
