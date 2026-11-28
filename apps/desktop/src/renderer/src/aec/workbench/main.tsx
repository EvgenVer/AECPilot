// The project's board, Gantt and canvas windows (tasks T100–T106, decision 0025, UR63).
//
// Its own HTML entry (`workbench.html`), not a route of the main window: mounting the
// donor's whole shell for a board would boot their application once more per window.
// The same renderer build, stylesheet and preload bridge; the view comes from `?win=`.
// The theme is the main window's (`apply-theme.ts`), the language the one it stored.

import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'

import '../../donor/styles.css'

import { followMainWindowTheme } from './apply-theme'
import { WorkbenchWindow } from './WorkbenchWindow'

followMainWindowTheme()

const params = new URLSearchParams(window.location.search)

createRoot(document.getElementById('root') as HTMLElement).render(
  <StrictMode>
    <WorkbenchWindow view={params.get('win') ?? 'board'} id={params.get('id') ?? ''} />
  </StrictMode>
)
