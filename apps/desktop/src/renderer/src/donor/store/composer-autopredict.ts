/**
 * Vendored from Hermes Desktop — do not refactor. See donor/README.md.
 * Source:  apps/desktop/src/store/composer-autopredict.ts
 * Commit:  d8778557d325ba4ad5c7da02ec9717c7e7b72e66 (v1.1.2)
 * License: MIT — Copyright (c) 2025 Nous Research (LICENSE.donor)
 * Edits: none
 */
/**
 * Whether the composer predicts what you are about to type.
 *
 * On by default: typing the start of a prompt sent before shows the rest as
 * dim ghost text (Tab / right arrow / End takes it), and an empty composer shows the
 * gateway's next-message suggestion as its placeholder. Off paints neither,
 * leaving those keys to the editor and skipping the history fetch, so the
 * composer stays quiet while the user types.
 */

import { Codecs, persistentAtom } from '@/lib/persisted'

const KEY = 'hermes.desktop.composerAutopredict.v1'

export const $composerAutopredict = persistentAtom(KEY, true, Codecs.bool)

export function setComposerAutopredict(enabled: boolean): void {
  $composerAutopredict.set(enabled)
}
