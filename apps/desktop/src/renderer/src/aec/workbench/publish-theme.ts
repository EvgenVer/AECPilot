// Task T100: the main window tells the workbench windows how it is painted.
//
// The donor's theme code (`donor/themes/context.tsx`) resolves the skin, the mode and the
// accent into classes, data attributes and inline variables on `<html>`, and it pulls in
// their session store to do so. A board window should look the same without booting all
// that, so the main window — the one that runs their theme — publishes exactly what it
// painted, and the workbench windows put the same on their own `<html>`
// (`apply-theme.ts`). Our module, no donor file changed.

import type { WorkbenchTheme } from '../../../../shared/workbench'

export function snapshotTheme(root: HTMLElement): WorkbenchTheme {
  const dataset: Record<string, string> = {}
  for (const [key, value] of Object.entries(root.dataset)) {
    if (value !== undefined) dataset[key] = value
  }
  return { className: root.className, style: root.getAttribute('style') ?? '', dataset }
}

/** Publishes the theme now and after every change of `<html>`; returns the stop. */
export function publishThemeForWorkbench(
  root: HTMLElement = document.documentElement,
  publish: (theme: WorkbenchTheme) => void = (theme) =>
    window.aecpilot?.workbenchPublishTheme?.(theme)
): () => void {
  let last = ''
  let timer: ReturnType<typeof setTimeout> | undefined
  const send = (): void => {
    const theme = snapshotTheme(root)
    const key = JSON.stringify(theme)
    if (key === last) return
    last = key
    publish(theme)
  }
  const observer = new MutationObserver(() => {
    clearTimeout(timer)
    timer = setTimeout(send, 100)
  })
  observer.observe(root, { attributes: true })
  send()
  return () => {
    clearTimeout(timer)
    observer.disconnect()
  }
}
