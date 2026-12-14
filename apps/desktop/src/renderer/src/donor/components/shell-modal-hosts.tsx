/**
 * Vendored from Hermes Desktop — do not refactor. See donor/README.md.
 * Source:  apps/desktop/src/components/shell-modal-hosts.tsx
 * Commit:  0d1146454c1f98757ec420f14ab480c29dc8367e (v1.0.3)
 * License: MIT — Copyright (c) 2025 Nous Research (LICENSE.donor)
 * Edits: none
 */
import { useStore } from '@nanostores/react'
import { atom } from 'nanostores'

import { ConfirmHost } from '@/components/confirm-host'
import { FirstRunRemoteSetup } from '@/components/remote-setup/first-run'

/**
 * The install gate's "Connect to existing" step. Shell-level state (like
 * confirm()'s question) because the sidebar's connection/profile pickers
 * unmount at the narrow breakpoint — a screen owned by the picker would vanish
 * mid-resize, right after the user chose it.
 */
export const $firstRunRemoteSetupOpen = atom(false)

export function FirstRunRemoteSetupHost() {
  const open = useStore($firstRunRemoteSetupOpen)

  if (!open) {
    return null
  }

  return <FirstRunRemoteSetup onBack={() => $firstRunRemoteSetupOpen.set(false)} />
}

/** One mount point for the shell's modal hosts: confirm()'s question and the
 *  install gate's connect-to-existing step. Both must outlive the sidebar that
 *  raised them. */
export function ShellModalHosts() {
  return (
    <>
      <ConfirmHost />
      <FirstRunRemoteSetupHost />
    </>
  )
}
