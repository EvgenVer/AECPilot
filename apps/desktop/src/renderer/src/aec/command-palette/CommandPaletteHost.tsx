// Their palette, on screen only while it is in use.
//
// `CommandPalette` of v1.1.2 (and of their main branch on 2026-12-28) starts a
// one-second timer that unmounts a closed body, also when no body was ever
// mounted. React keeps that no-op `false` in the state queue, and it wins over the
// `true` of the first opening: the palette counts as open and shows nothing, so
// the first Ctrl+K after a start did nothing at all. Mounted closed for less than
// their second, the palette never reaches that timer. Drop this host once the
// pinned core has the fix.

import { useStore } from '@nanostores/react'
import { useEffect, useState } from 'react'

import { CommandPalette } from '../../donor/app/command-palette'
import { $commandPaletteOpen } from '../../donor/store/command-palette'

/** Longer than the closing animation, shorter than their `EXIT_FALLBACK_MS` (1000). */
const LEAVE_MS = 700

export function CommandPaletteHost(): React.JSX.Element | null {
  const open = useStore($commandPaletteOpen)
  const [present, setPresent] = useState(open)

  // During render: the box must have focus before the shortcut's key event ends.
  if (open && !present) {
    setPresent(true)
  }

  useEffect(() => {
    if (open || !present) {
      return
    }

    const timer = setTimeout(() => setPresent(false), LEAVE_MS)

    return () => clearTimeout(timer)
  }, [open, present])

  return present ? <CommandPalette /> : null
}
