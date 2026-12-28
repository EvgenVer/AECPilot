/**
 * Vendored from Hermes Desktop — do not refactor. See donor/README.md.
 * Source:  apps/desktop/src/lib/external-open.ts
 * Commit:  d8778557d325ba4ad5c7da02ec9717c7e7b72e66 (v1.1.2)
 * License: MIT — Copyright (c) 2025 Nous Research (LICENSE.donor)
 * Edits: none
 */
/** Zero-dependency external-URL opener helpers so lightweight UI components can route
 *  `<a target="_blank">` clicks through Electron's audited `hermes:openExternal` IPC without
 *  pulling in `@/lib/external-link`'s icon/keybind/platform graph. */

export function hasExternalOpener(): boolean {
  return typeof window !== 'undefined' && typeof window.hermesDesktop?.openExternal === 'function'
}

export function openExternalLink(href: string): void {
  if (href && hasExternalOpener()) {
    void window.hermesDesktop?.openExternal(href)
  }
}

/** Click handler for `<a target="_blank">` anchors that must open in the OS browser in Electron
 *  (where `setWindowOpenHandler` unconditionally denies popups for GHSA-9f4c-93c8-jc8g). Preserves
 *  native `<a href>` navigation when no desktop bridge is installed, right-click Copy Link, and
 *  keyboard Enter activation. */
export function handleExternalAnchorClick(
  event: { defaultPrevented?: boolean; preventDefault: () => void },
  href: null | string | undefined
): void {
  if (event.defaultPrevented || !href || !hasExternalOpener()) {
    return
  }

  event.preventDefault()
  openExternalLink(href)
}

/** Middle-click (`auxclick`, button === 1) twin of `handleExternalAnchorClick`. */
export function handleExternalAnchorAuxClick(
  event: { button: number; defaultPrevented?: boolean; preventDefault: () => void },
  href: null | string | undefined
): void {
  if (event.button === 1) {
    handleExternalAnchorClick(event, href)
  }
}
