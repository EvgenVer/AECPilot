/**
 * Vendored from Hermes Desktop — do not refactor. See donor/README.md.
 * Source:  apps/desktop/src/app/contrib/scoped-titlebar-body.tsx
 * Commit:  d8778557d325ba4ad5c7da02ec9717c7e7b72e66 (v1.1.2)
 * License: MIT — Copyright (c) 2025 Nous Research (LICENSE.donor)
 * Edits: none
 */
import type { CSSProperties, ReactNode } from 'react'

import { TitlebarToolsWidthContext } from '../shell/titlebar'

/** Scope dynamic titlebar tool-width CSS vars to the tiny siblings that read
 *  them so toggling the sidebar or right panel does not invalidate inherited
 *  custom properties across all of `children`. */
export function ScopedTitlebarBody({
  children,
  controls,
  sessionTab,
  showChrome,
  systemToolsWidth,
  titlebarToolsWidth
}: {
  children: ReactNode
  controls: ReactNode
  sessionTab: ReactNode
  showChrome: boolean
  systemToolsWidth: string
  titlebarToolsWidth: string
}) {
  return (
    <>
      {showChrome && (
        <div className="contents" style={{ '--shell-preview-toolbar-gap': systemToolsWidth } as CSSProperties}>
          {controls}
        </div>
      )}
      <TitlebarToolsWidthContext.Provider value={titlebarToolsWidth}>{children}</TitlebarToolsWidthContext.Provider>
      {showChrome && sessionTab}
    </>
  )
}
