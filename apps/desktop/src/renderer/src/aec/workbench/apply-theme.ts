// Task T100: a workbench window paints itself with the main window's theme
// (`publish-theme.ts`). Without a main window yet (opened alone in a test) it follows the
// system's light or dark.

import { useSyncExternalStore } from 'react'

import type { WorkbenchTheme } from '../../../../shared/workbench'

export function applyTheme(root: HTMLElement, theme: WorkbenchTheme): void {
  root.className = theme.className
  root.setAttribute('style', theme.style)
  for (const key of Object.keys(root.dataset)) delete root.dataset[key]
  for (const [key, value] of Object.entries(theme.dataset)) root.dataset[key] = value
}

export function followMainWindowTheme(root: HTMLElement = document.documentElement): () => void {
  const api = window.aecpilot
  if (!api?.workbenchTheme) return () => undefined
  const fallback = (): void => {
    const dark = window.matchMedia?.('(prefers-color-scheme: dark)').matches ?? false
    root.classList.toggle('dark', dark)
    root.style.setProperty('color-scheme', dark ? 'dark' : 'light')
  }
  void api.workbenchTheme().then((theme) => (theme ? applyTheme(root, theme) : fallback()))
  return api.onWorkbenchTheme((theme) => applyTheme(root, theme))
}

function followClass(changed: () => void): () => void {
  const watch = new MutationObserver(changed)
  watch.observe(document.documentElement, { attributeFilter: ['class'] })
  return () => watch.disconnect()
}

/** Whether the window is dark now, for what does not read the theme from CSS (Excalidraw). */
export function useDark(): boolean {
  return useSyncExternalStore(followClass, () =>
    document.documentElement.classList.contains('dark')
  )
}
