/**
 * Vendored from Hermes Desktop — do not refactor. See donor/README.md.
 * Source:  apps/desktop/src/app/redesign/composer-surface-backing.tsx
 * Commit:  0d1146454c1f98757ec420f14ab480c29dc8367e (v1.0.3)
 * License: MIT — Copyright (c) 2025 Nous Research (LICENSE.donor)
 * Edits: none
 */
import './portal-composer.css'

import { composerInputBacking } from '@/components/chat/composer-dock'
import { usePortalShell } from '@/store/shell-variant'

/** Decorative only: no editor remount, timers, or session state. */
export function ComposerSurfaceBacking({ guidedChat = false }: { guidedChat?: boolean }) {
  const portal = usePortalShell()

  return (
    <>
      {portal && !guidedChat && <span aria-hidden className="portal-composer-edge" />}
      <div aria-hidden className={composerInputBacking} />
    </>
  )
}
