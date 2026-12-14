/**
 * Vendored from Hermes Desktop — do not refactor. See donor/README.md.
 * Source:  apps/desktop/src/components/ui/disclosure-caret.tsx
 * Commit:  0d1146454c1f98757ec420f14ab480c29dc8367e (v1.0.3)
 * License: MIT — Copyright (c) 2025 Nous Research (LICENSE.donor)
 * Edits: none
 */
import { Codicon, type CodiconProps } from '@/components/ui/codicon'
import { cn } from '@/lib/utils'

interface DisclosureCaretProps extends Omit<CodiconProps, 'name'> {
  open: boolean
  /** Override the caret's rotation timing (tool drawers use the drawer curve). */
  durationMs?: number
  /** Easing for the rotation, e.g. the tool drawer's `cubic-bezier`. */
  ease?: string
  /** No rotation transition at all (reduced motion / animations paused). */
  instant?: boolean
}

// Chrome caret for collapsible sections: points right when closed (▶),
// rotates to point down (▼) when open. Override `className` to layer
// hover/opacity styling; twMerge resolves transition conflicts.
export function DisclosureCaret({ className, durationMs, ease, instant, open, size = '0.75rem', ...props }: DisclosureCaretProps) {
  const style =
    instant || durationMs !== undefined || ease
      ? {
          transitionDuration: instant ? '0ms' : `${durationMs ?? 150}ms`,
          transitionTimingFunction: instant ? 'linear' : ease
        }
      : undefined

  return (
    <Codicon
      className={cn('shrink-0 transition-transform duration-150', open && 'rotate-90', className)}
      name="chevron-right"
      size={size}
      style={style}
      {...props}
    />
  )
}
