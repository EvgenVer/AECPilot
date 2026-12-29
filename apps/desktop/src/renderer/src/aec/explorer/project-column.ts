// Owner's remark 2026-12-29 (UR89, task T162): the column with the project's files, the document
// and the side question is hidden and shown on its own, apart from the donor's side panel
// (Overview, changes, browser).
//
// The donor has one button for the whole right side: closing its file tree folds the side
// together with every column on it (`app/contrib/layout-sides.ts`), ours included. Its own tools
// are hidden one by one besides that, so when the project column is open the fold is taken back
// and only the tools stay hidden.

import { atom, computed } from 'nanostores'

import { togglePaneReveal } from '../../donor/components/pane-shell'
import { $narrowOverlayPaneIds } from '../../donor/components/pane-shell/narrow-overlay-state'
import { findGroupOfPane } from '../../donor/components/pane-shell/tree/model'
import {
  $collapsedTreeSides,
  $dismissedPanes,
  $hiddenStripTabs,
  $hiddenTreePanes,
  $layoutTree,
  $narrowViewport,
  revealTreePane,
  setTreePaneHidden,
  treeSideOfPane
} from '../../donor/components/pane-shell/tree/store'
import { modeLayout } from '../../donor/store/interface-mode'
import { $portalShell } from '../../donor/store/shell-variant'

export const PROJECT_PANES = ['aec-explorer', 'aec-viewer', 'aec-btw'] as const
const EXPLORER = PROJECT_PANES[0]
const STORAGE_KEY = 'aec.project-column'

/** `unset`: nobody has chosen yet, so opening a project shows the column. */
type Choice = 'closed' | 'open' | 'unset'

function stored(): Choice {
  try {
    const value = window.localStorage.getItem(STORAGE_KEY)
    return value === 'open' || value === 'closed' ? value : 'unset'
  } catch {
    return 'unset'
  }
}

const $choice = atom<Choice>(stored())

function choose(next: Choice): void {
  if ($choice.get() === next) return
  $choice.set(next)
  try {
    window.localStorage.setItem(STORAGE_KEY, next)
  } catch {
    // No storage: the choice lasts until the window closes.
  }
}

/** Panes of the column a person has not closed or hidden one by one. */
function available(): string[] {
  return PROJECT_PANES.filter(
    (id) => !$hiddenStripTabs.get().has(id) && !$dismissedPanes.get().has(id)
  )
}

/** Whether the column is on the screen: what the buttons say. */
export const $projectColumnShown = computed(
  [
    $hiddenTreePanes,
    $dismissedPanes,
    $collapsedTreeSides,
    $layoutTree,
    $narrowViewport,
    $narrowOverlayPaneIds
  ],
  (hidden, dismissed, collapsed, _tree, narrow, overlays) => {
    if (narrow) return PROJECT_PANES.some((id) => overlays.has(id))
    return PROJECT_PANES.some((id) => {
      const side = treeSideOfPane(id)
      return !hidden.has(id) && !dismissed.has(id) && !(side && collapsed.has(side))
    })
  }
)

let applying = false

function hideAll(): void {
  applying = true
  try {
    for (const id of PROJECT_PANES) setTreePaneHidden(id, true)
  } finally {
    applying = false
  }
}

/** Shows the column with `front` on top, or with the tab that was there before. */
export function showProjectColumn(front?: string): void {
  const tree = $layoutTree.get()
  const last = tree ? findGroupOfPane(tree, EXPLORER)?.active : undefined
  const tabs = available()
  const target = front ?? (last && tabs.includes(last) ? last : (tabs[0] ?? EXPLORER))
  applying = true
  try {
    choose('open')
    for (const id of tabs) setTreePaneHidden(id, false)
  } finally {
    applying = false
  }
  revealTreePane(target)
  if ($narrowViewport.get() && !$narrowOverlayPaneIds.get().has(target)) {
    togglePaneReveal(target, 'open')
  }
}

export function hideProjectColumn(): void {
  if ($narrowViewport.get()) {
    // A narrow window draws the column as a sheet over the chat; closing it is not a choice.
    const sheet = PROJECT_PANES.find((id) => $narrowOverlayPaneIds.get().has(id))
    if (sheet) togglePaneReveal(sheet, 'close')
    return
  }
  choose('closed')
  hideAll()
}

export function toggleProjectColumn(): void {
  if ($projectColumnShown.get()) hideProjectColumn()
  else showProjectColumn()
}

/** A project has opened: its files are shown unless the person keeps the column closed. */
export function projectOpened(): void {
  if ($choice.get() !== 'closed') showProjectColumn(EXPLORER)
}

/** Takes back the donor's fold of a side our column stands on. */
function keepSideOpen(): void {
  if ($choice.get() !== 'open' || !$portalShell.get()) return
  const side = treeSideOfPane(EXPLORER)
  if (!side || !$collapsedTreeSides.get().has(side) || treeSideOfPane('sessions') === side) return
  // Not `setTreeSideCollapsed`: that one also brings back the tabs a person closed.
  $collapsedTreeSides.set(new Set([...$collapsedTreeSides.get()].filter((one) => one !== side)))
}

function followPanes(): void {
  if (applying || $choice.get() !== 'closed') return
  const shown = PROJECT_PANES.filter((id) => !$hiddenTreePanes.get().has(id))
  if (shown.length === 0) return
  // A switch of the interface mode re-applies its own record of hidden tabs; anything else that
  // shows one of ours is a request to see it («Открыть предпросмотр», ⌘K).
  if (modeLayout.restoring) hideAll()
  else showProjectColumn(shown[0])
}

/** The human's terminal pane is not in the product, but the donor's layouts still carry its place,
 *  and nothing hides a pane that never registers. The side button then counted it as an open tool:
 *  it said «hide» with nothing shown, and its first press did nothing. */
function keepTerminalHidden(): void {
  if (!$hiddenTreePanes.get().has('terminal')) setTreePaneHidden('terminal', true)
}

export function bindProjectColumn(): void {
  keepTerminalHidden()
  $hiddenTreePanes.listen(keepTerminalHidden)
  if ($choice.get() === 'closed') hideAll()
  $hiddenTreePanes.listen(followPanes)
  $collapsedTreeSides.listen(keepSideOpen)
  $layoutTree.listen(keepSideOpen)
}
