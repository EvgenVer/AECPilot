/**
 * Vendored from Hermes Desktop — do not refactor. See donor/README.md.
 * Source:  apps/desktop/src/components/pane-shell/tree/store-view-splits.ts
 * Commit:  0d1146454c1f98757ec420f14ab480c29dc8367e (v1.0.3)
 * License: MIT — Copyright (c) 2025 Nous Research (LICENSE.donor)
 * Edits: none
 */
import { atom } from 'nanostores'

import type { LayoutNode } from './model'

/** Weights of the splits a view draws that the saved tree does not hold (`LayoutTreeRoot`'s `view`,
 *  e.g. the phone's terminal under the chat): their dividers resize in memory, never into the saved
 *  arrangement. */
export const $viewSplitWeights = atom<ReadonlyMap<string, number[]>>(new Map())

/** Keeps `weights` in memory when `splitId` is a view's: absent from the saved `tree`, or saved at
 *  another length (a wrong-length list would make the loader reject the whole saved layout). */
export function keptAsViewSplit(tree: LayoutNode, splitId: string, weights: number[]): boolean {
  if (findSplitWeights(tree, splitId)?.length === weights.length) {
    return false
  }

  $viewSplitWeights.set(new Map($viewSplitWeights.get()).set(splitId, weights))

  return true
}

export function findSplitWeights(node: LayoutNode, splitId: string): number[] | null {
  if (node.type !== 'split') {
    return null
  }

  if (node.id === splitId) {
    return node.weights
  }

  for (const child of node.children) {
    const hit = findSplitWeights(child, splitId)

    if (hit) {
      return hit
    }
  }

  return null
}
