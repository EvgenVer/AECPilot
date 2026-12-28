/**
 * Vendored from Hermes Desktop — do not refactor. See donor/README.md.
 * Source:  apps/desktop/src/lib/open-for-typing.ts
 * Commit:  d8778557d325ba4ad5c7da02ec9717c7e7b72e66 (v1.1.2)
 * License: MIT — Copyright (c) 2025 Nous Research (LICENSE.donor)
 * Edits: none
 */
import { flushSync } from 'react-dom'

/**
 * Opens something the user is about to type into, with its box on screen and focused before the key
 * press that opened it ends. The browser hands the next key to whatever has focus by then, so even
 * letters typed without a pause reach the box, in order, and never the message being written.
 */
export function openForTyping<T>(open: () => T): T {
  return flushSync(open)
}
