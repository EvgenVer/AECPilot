/**
 * Vendored from Hermes Desktop — do not refactor. See donor/README.md.
 * Source:  apps/desktop/src/app/cron/landing.ts
 * Commit:  0d1146454c1f98757ec420f14ab480c29dc8367e (v1.0.3)
 * License: MIT — Copyright (c) 2025 Nous Research (LICENSE.donor)
 * Edits: none
 */
/** The schedule the detail shows: the one asked for while it is still listed, else the first listed,
 *  so the detail is never empty while there are schedules. `null` only for an empty list. */
export function pickSchedule<T extends { id: string }>(listed: readonly T[], wanted: null | string): T | null {
  return listed.find(job => job.id === wanted) ?? listed[0] ?? null
}
