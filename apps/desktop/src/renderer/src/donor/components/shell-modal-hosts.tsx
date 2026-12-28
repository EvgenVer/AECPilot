/**
 * Vendored from Hermes Desktop — do not refactor. See donor/README.md.
 * Source:  apps/desktop/src/components/shell-modal-hosts.tsx
 * Commit:  d8778557d325ba4ad5c7da02ec9717c7e7b72e66 (v1.1.2)
 * License: MIT — Copyright (c) 2025 Nous Research (LICENSE.donor)
 * Edits: none
 */
import { useStore } from '@nanostores/react'
import { atom } from 'nanostores'
import { lazy, Suspense } from 'react'

import { ConfirmHost } from '@/components/confirm-host'
import { FirstRunRemoteSetup } from '@/components/remote-setup/first-run'
import { $fileHistoryTarget } from '@/store/file-history'

// The file viewers behind it load on first use.
const FileHistoryDialog = lazy(() => import('@/components/file-history-dialog'))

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

  return <FirstRunRemoteSetup allowPortal onBack={() => $firstRunRemoteSetupOpen.set(false)} />
}

function FileHistoryHost() {
  return useStore($fileHistoryTarget) ? (
    <Suspense>
      <FileHistoryDialog />
    </Suspense>
  ) : null
}

/** One mount point for the shell's modal hosts: confirm()'s question, the
 *  install gate's connect-to-existing step and a file's version history. Each must
 *  outlive the surface that raised it. */
export function ShellModalHosts() {
  return (
    <>
      <ConfirmHost />
      <FirstRunRemoteSetupHost />
      <FileHistoryHost />
    </>
  )
}
