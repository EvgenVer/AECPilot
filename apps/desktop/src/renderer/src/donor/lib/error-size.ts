/**
 * Vendored from Hermes Desktop — do not refactor. See donor/README.md.
 * Source:  apps/desktop/src/lib/error-size.ts
 * Commit:  d8778557d325ba4ad5c7da02ec9717c7e7b72e66 (v1.1.2)
 * License: MIT — Copyright (c) 2025 Nous Research (LICENSE.donor)
 * Edits: none
 */
/** Error text above this many UTF-8 bytes is neither parsed nor shown: some of the patterns that read
 *  an error slow down sharply on megabytes of text, and nobody can read that much in a toast. */
export const MAX_ERROR_TEXT_BYTES = 100 * 1024

/** Whether *text* is over the limit. A string never has fewer UTF-8 bytes than its length, so only
 *  one that is short enough to be under the limit is ever encoded. */
export function isErrorTextTooLarge(text: string): boolean {
  return text.length > MAX_ERROR_TEXT_BYTES || new TextEncoder().encode(text).length > MAX_ERROR_TEXT_BYTES
}
