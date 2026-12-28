/**
 * Vendored from Hermes Desktop — do not refactor. See donor/README.md.
 * Source:  apps/desktop/src/app/chat/overlay/highlights.ts
 * Commit:  d8778557d325ba4ad5c7da02ec9717c7e7b72e66 (v1.1.2)
 * License: MIT — Copyright (c) 2025 Nous Research (LICENSE.donor)
 * Edits: none
 */
/** Shared registry entry; instances add and remove only their own Range objects. */
export function sharedHighlight(name: string): Highlight {
  const existing = CSS.highlights.get(name)

  if (existing) {
    return existing
  }

  const created = new Highlight()
  CSS.highlights.set(name, created)

  return created
}

export function release(name: string, ranges: Iterable<Range>) {
  const highlight = CSS.highlights.get(name)

  if (!highlight) {
    return
  }

  for (const range of ranges) {
    highlight.delete(range)
  }

  if (highlight.size === 0) {
    CSS.highlights.delete(name)
  }
}
