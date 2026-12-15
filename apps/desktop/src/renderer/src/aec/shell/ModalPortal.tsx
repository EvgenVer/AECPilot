import type { ReactNode } from 'react'
import { createPortal } from 'react-dom'

/**
 * Mounts one of our modal overlays at the document root, the way their Radix dialogs mount.
 *
 * Task T124: in the new view our dialogs open from status-bar chips (project, memory, project
 * instructions), and a chip styles its subtree — the bar's monospace face, 11px type, a fixed
 * height. A dialog rendered inside the chip inherited all of it, and a tall one ran past the window
 * with no way to scroll to its buttons. At the root it inherits only the window's own typography.
 */
export function ModalPortal({ children }: { children: ReactNode }): ReactNode {
  return typeof document === 'undefined' ? children : createPortal(children, document.body)
}
