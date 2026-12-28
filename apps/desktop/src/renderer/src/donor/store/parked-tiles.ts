/**
 * Vendored from Hermes Desktop — do not refactor. See donor/README.md.
 * Source:  apps/desktop/src/store/parked-tiles.ts
 * Commit:  d8778557d325ba4ad5c7da02ec9717c7e7b72e66 (v1.1.2)
 * License: MIT — Copyright (c) 2025 Nous Research (LICENSE.donor)
 * Edits: none
 */
import { atom } from 'nanostores'

/** Stored ids of session tiles whose pane is PARKED (unmounted by the zone's
 *  bounded keep-alive, pane-lifecycle.ts). A parked tile still exists, so it
 *  used to count as "referenced" and its full transcript stayed pinned in the
 *  warm cache forever — the retained-`$messages` leak of #77311. Parked tiles
 *  are unreferenced for eviction; the tile's resume path re-hydrates from the
 *  backend on unpark exactly as a cold mount does. */
export const $parkedTileStoredIds = atom<ReadonlySet<string>>(new Set())

const parkedTilesByZone = new Map<string, readonly string[]>()

/** Each pane zone reports its own parked session tiles; the atom is the union. */
export function setZoneParkedTiles(zoneKey: string, storedSessionIds: readonly string[]): void {
  if (storedSessionIds.length === 0) {
    parkedTilesByZone.delete(zoneKey)
  } else {
    parkedTilesByZone.set(zoneKey, storedSessionIds)
  }

  const next = new Set([...parkedTilesByZone.values()].flat())
  const prev = $parkedTileStoredIds.get()

  if (next.size === prev.size && [...next].every(id => prev.has(id))) {
    return
  }

  $parkedTileStoredIds.set(next)
}
