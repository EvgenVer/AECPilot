/**
 * Vendored from Hermes Desktop — do not refactor. See donor/README.md.
 * Source:  apps/desktop/src/app/chat/composer/large-paste.test.ts
 * Commit:  d8778557d325ba4ad5c7da02ec9717c7e7b72e66 (v1.1.2)
 * License: MIT — Copyright (c) 2025 Nous Research (LICENSE.donor)
 * Edits: none
 */
import { describe, expect, it, onTestFinished, vi } from 'vitest'

import {
  LARGE_PASTE_ATTACHMENT_THRESHOLD,
  LARGE_PASTE_MAX_BYTES,
  oversizedPasteBytes,
  pasteSizeLabel,
  shouldConvertPasteToAttachment
} from './large-paste'

describe('large paste policy', () => {
  it('converts only pastes strictly past the threshold', () => {
    expect(shouldConvertPasteToAttachment('a'.repeat(LARGE_PASTE_ATTACHMENT_THRESHOLD))).toBe(false)
    expect(shouldConvertPasteToAttachment('a'.repeat(LARGE_PASTE_ATTACHMENT_THRESHOLD + 1))).toBe(true)
  })

  it('labels the chip by encoded byte size, not character count', () => {
    expect(pasteSizeLabel('a'.repeat(512))).toBe('512 B')
    expect(pasteSizeLabel('\u00e9'.repeat(1024))).toBe('2.0 KB')
  })

  it.each([
    ['one-byte', 'x', 1],
    ['two-byte', 'é', 2],
    ['three-byte', '漢', 3],
    ['four-byte', '🙂', 4]
  ])('applies the byte cap exactly to %s characters', (_name, char, bytes) => {
    const fits = Math.floor(LARGE_PASTE_MAX_BYTES / bytes)

    expect(oversizedPasteBytes(char.repeat(fits))).toBeNull()
    expect(oversizedPasteBytes(char.repeat(fits + 1))).toBe((fits + 1) * bytes)
  })

  it('settles an ordinary paste without encoding a copy of it', () => {
    const encode = vi.spyOn(TextEncoder.prototype, 'encode')
    onTestFinished(() => encode.mockRestore())

    expect(oversizedPasteBytes('漢'.repeat(100_000))).toBeNull()
    expect(encode).not.toHaveBeenCalled()
  })
})
