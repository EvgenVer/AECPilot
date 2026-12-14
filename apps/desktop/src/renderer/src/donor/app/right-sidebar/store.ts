/**
 * Vendored from Hermes Desktop — do not refactor. See donor/README.md.
 * Source:  apps/desktop/src/app/right-sidebar/store.ts
 * Commit:  0d1146454c1f98757ec420f14ab480c29dc8367e (v1.0.3)
 * License: MIT — Copyright (c) 2025 Nous Research (LICENSE.donor)
 * Edits: none
 */
import { atom, computed } from 'nanostores'

import { isOutsideChatRow } from '@/components/pane-shell/tree/model'
import { $layoutTree } from '@/components/pane-shell/tree/store'
import { persistBoolean, storedBoolean } from '@/lib/storage'
import { $showsAdvancedChrome, modeBound } from '@/store/interface-mode'
import { $portalShell } from '@/store/shell-variant'

const TAKEOVER_KEY = 'hermes.desktop.terminalTakeover'

// Simple mode rests the terminal closed without touching this preference; ⌃`
// still brings it up for the session.
const $terminalTakeoverPref = atom(storedBoolean(TAKEOVER_KEY, false))

$terminalTakeoverPref.subscribe(active => persistBoolean(TAKEOVER_KEY, active))

export const $terminalTakeover = modeBound('terminalOpen', $terminalTakeoverPref, active =>
  $terminalTakeoverPref.set(active)
)

// Keep the collapsed bottom restore rail visible in Redesigned UI when terminal owns a dedicated band outside the chat row.
export const $terminalCollapsedRail = computed(
  [$showsAdvancedChrome, $portalShell, $layoutTree],
  (advanced, redesigned, tree) => advanced && (!redesigned || isOutsideChatRow(tree, 'terminal'))
)

export const setTerminalTakeover = (active: boolean) => $terminalTakeover.set(active)

/** A command queued to run in one embedded terminal tab. That tab flushes (and clears) it once
 *  its session is live, so a value set before the pane mounts still runs. Cleared after flush so
 *  a later remount can't replay it. Queue it with `runInTerminal`, which picks the tab. */
export interface TerminalInjection {
  command: string
  /** The tab that runs it: on the command's own machine. */
  terminalId: string
}

export const $terminalInjection = atom<null | TerminalInjection>(null)
