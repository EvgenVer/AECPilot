/**
 * Vendored from Hermes Desktop — do not refactor. See donor/README.md.
 * Source:  apps/desktop/src/app/capabilities/catalog/catalog-more-button.tsx
 * Commit:  0d1146454c1f98757ec420f14ab480c29dc8367e (v1.0.3)
 * License: MIT — Copyright (c) 2025 Nous Research (LICENSE.donor)
 * Edits: none
 */
import { Button } from '@/components/ui/button'
import { useI18n } from '@/i18n'

/** Hermes Market's "Show more" at the foot of a shelf or list: a soft-fill button, not muted inline
 *  text. As 12px text at the muted foreground with no box it read as a caption, and the only way
 *  past the first rows went unnoticed on the page background. */
export function CatalogMoreButton({ className, onMore }: { className?: string; onMore: () => void }) {
  const { t } = useI18n()

  return (
    <Button className={className} onClick={onMore} size="sm" variant="secondary">
      {t.catalog.more}
    </Button>
  )
}
