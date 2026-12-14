/**
 * Vendored from Hermes Desktop — do not refactor. See donor/README.md.
 * Source:  apps/desktop/src/app/chat/composer/portal/tip.ts
 * Commit:  0d1146454c1f98757ec420f14ab480c29dc8367e (v1.0.3)
 * License: MIT — Copyright (c) 2025 Nous Research (LICENSE.donor)
 * Edits: none
 */
/** 350ms is the ticket's hover delay: long enough that a passing cursor never flashes a tip,
 *  short enough that an intentional hover reads as answered. Keyboard focus opens immediately. */
export { HOVERABLE_TIP_DELAY_MS as PORTAL_TIP_DELAY } from '@/components/ui/tooltip'
