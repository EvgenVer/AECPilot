/**
 * Vendored from Hermes Desktop — do not refactor. See donor/README.md.
 * Source:  apps/desktop/src/app/settings/system/status-items-context.ts
 * Commit:  0d1146454c1f98757ec420f14ab480c29dc8367e (v1.0.3)
 * License: MIT — Copyright (c) 2025 Nous Research (LICENSE.donor)
 * Edits: none
 */
import { createContext, type ReactNode } from 'react'

/** The statusbar readouts the wiring computes for the Status section. Settings renders them without
 *  owning the statusbar's actions bag. */
export const SystemStatusItemsContext = createContext<ReactNode>(null)
