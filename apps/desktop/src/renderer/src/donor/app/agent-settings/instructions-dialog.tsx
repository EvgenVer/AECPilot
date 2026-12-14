/**
 * Vendored from Hermes Desktop — do not refactor. See donor/README.md.
 * Source:  apps/desktop/src/app/agent-settings/instructions-dialog.tsx
 * Commit:  0d1146454c1f98757ec420f14ab480c29dc8367e (v1.0.3)
 * License: MIT — Copyright (c) 2025 Nous Research (LICENSE.donor)
 * Edits: none
 */
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'

import { useAgentOverviewCopy } from './overview-copy'

/** Leaving Instructions with an unsaved draft: the safe answer is focused, Esc keeps editing, and
 *  the destructive answer is the one danger-solid action on the page. */
export function LeaveInstructionsDialog({
  onDiscard,
  onKeepEditing,
  open
}: {
  onDiscard: () => void
  onKeepEditing: () => void
  open: boolean
}) {
  const copy = useAgentOverviewCopy()

  return (
    <Dialog onOpenChange={value => !value && onKeepEditing()} open={open}>
      <DialogContent className="agent-leave-dialog max-w-md" showCloseButton={false}>
        <DialogHeader>
          <DialogTitle>{copy.instructionsLeaveTitle}</DialogTitle>
          <DialogDescription>{copy.instructionsLeaveDescription}</DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <Button autoFocus onClick={onKeepEditing} variant="secondary">
            {copy.keepEditing}
          </Button>
          <Button onClick={onDiscard} variant="destructive">
            {copy.discardChanges}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
