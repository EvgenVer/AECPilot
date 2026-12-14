/**
 * Vendored from Hermes Desktop — do not refactor. See donor/README.md.
 * Source:  apps/desktop/src/components/chat/shiki-plain.tsx
 * Commit:  0d1146454c1f98757ec420f14ab480c29dc8367e (v1.0.3)
 * License: MIT — Copyright (c) 2025 Nous Research (LICENSE.donor)
 * Edits: none
 */
import type { Ref } from 'react'

/** Matches highlighted markup so loading a grammar changes color, not layout. */
export function PlainShiki({ code, elementRef }: { code: string; elementRef?: Ref<HTMLDivElement> }) {
  return (
    <div className="rs-root not-prose" ref={elementRef}>
      <pre className="shiki" style={{ backgroundColor: 'transparent', margin: 0 }}>
        <code>{code}</code>
      </pre>
    </div>
  )
}
