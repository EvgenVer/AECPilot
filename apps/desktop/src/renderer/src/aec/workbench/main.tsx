// The project's board, Gantt and canvas windows (tasks T100–T106, decision 0025, UR63).
//
// Its own HTML entry (`workbench.html`), not a route of the main window: mounting the
// donor's whole shell for a board would boot their application once more per window.
// The same renderer build, stylesheet and preload bridge; the view comes from `?win=`.
// The theme is the main window's (`apply-theme.ts`), the language the one it stored.

import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'

import '../../donor/styles.css'
// Task T142: the new look lives in these sheets, not in `styles.css`; without them the
// buttons and fields of these windows stayed as they were in 0.2. The order is `main.tsx`'s.
import '../../donor/app/redesign/tokens/index.css'
import '../appearance/portal-brand.css'
import '../../donor/app/redesign/portal-stylesheets'
import './workbench.css'

import { followMainWindowTheme } from './apply-theme'
import { WorkbenchWindow } from './WorkbenchWindow'

followMainWindowTheme()

// Task T104: Excalidraw takes its fonts from next to this page (`electron.vite.config.ts`
// copies them there), never from its CDN — the CSP refuses it and the program works offline.
;(window as unknown as { EXCALIDRAW_ASSET_PATH: string }).EXCALIDRAW_ASSET_PATH = new URL(
  './excalidraw-assets/',
  window.location.href
).href

const params = new URLSearchParams(window.location.search)

if (params.get('win') === 'helper') {
  // Task T106: the hidden window that draws for the agent's canvas tools; no React root.
  void import('./canvas/helper').then((module) => module.startCanvasHelper())
} else {
  mount()
}

function mount(): void {
  createRoot(document.getElementById('root') as HTMLElement).render(
    <StrictMode>
      <WorkbenchWindow
        view={params.get('win') ?? 'board'}
        id={params.get('id') ?? ''}
        focus={params.get('el') ?? ''}
      />
    </StrictMode>
  )
}
