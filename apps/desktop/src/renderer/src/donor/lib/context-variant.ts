/**
 * Vendored from Hermes Desktop — do not refactor. See donor/README.md.
 * Source:  apps/desktop/src/lib/context-variant.ts
 * Commit:  0d1146454c1f98757ec420f14ab480c29dc8367e (v1.0.3)
 * License: MIT — Copyright (c) 2025 Nous Research (LICENSE.donor)
 * Edits: none
 */
/** Codex's opt-in large-context sibling (`gpt-6-sol` → `gpt-6-sol-900k`): a Hermes-side
 *  alias the backend synthesizes from the account catalog and strips before the wire. */
export const CONTEXT_VARIANT_SUFFIX = '-900k'

/** `872K` for a budget the account publishes; the suffix's own `900K` otherwise. */
export function contextBudgetLabel(tokens?: number | null): string {
  return tokens && Number.isSafeInteger(tokens) && tokens > 0 ? `${Math.round(tokens / 1000)}K` : '900K'
}

/** The base model a `…-900k` large-context pick runs, or null for any other id. */
export function contextPickBase(model: string): null | string {
  const trimmed = model.trim()

  return trimmed.toLowerCase().endsWith(CONTEXT_VARIANT_SUFFIX) ? trimmed.slice(0, -CONTEXT_VARIANT_SUFFIX.length) : null
}
