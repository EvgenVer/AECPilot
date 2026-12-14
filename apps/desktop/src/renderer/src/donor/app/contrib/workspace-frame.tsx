/**
 * Vendored from Hermes Desktop — do not refactor. See donor/README.md.
 * Source:  apps/desktop/src/app/contrib/workspace-frame.tsx
 * Commit:  0d1146454c1f98757ec420f14ab480c29dc8367e (v1.0.3)
 * License: MIT — Copyright (c) 2025 Nous Research (LICENSE.donor)
 * Edits: none
 */
import { $workspaceLayoutView } from '@/app/redesign/phone-terminal-dock'
import { LayoutTreeRoot } from '@/components/pane-shell/tree/renderer'

import { LayoutTreeCover } from './route-cover'
import { WiredPane } from './wiring'

/**
 * The workspace frame: the layout tree and the persistent xterm host INSIDE it.
 *
 * The frame is `[data-slot='layout-cover']`, a stacking context of its own
 * (`isolation: isolate`, portal-shell.css) with `overflow: clip`. The xterm host
 * is a root-level `position: fixed; z-index: 4` layer chasing the terminal
 * pane's slot, so as a shell SIBLING of the frame it painted over everything
 * inside — including every drop sheet the tree paints at z-40: dragging a tab
 * over a right-hand panel with the terminal open showed an overlay clipped to
 * the tab row, the rest buried under the terminal's opaque surface.
 *
 * Mounted here it stays above the pane bodies it covers (hosts are z-0) and
 * below the tree's own veils, sashes and drop sheets. `position: fixed` still
 * resolves against the viewport: nothing in the frame's chain creates a fixed
 * containing block.
 */
export function WorkspaceFrame() {
  return (
    <LayoutTreeCover>
      <LayoutTreeRoot titlebar view={$workspaceLayoutView} />
      <WiredPane part="terminalHost" />
    </LayoutTreeCover>
  )
}
