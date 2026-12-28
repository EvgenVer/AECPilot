/**
 * Vendored from Hermes Desktop — do not refactor. See donor/README.md.
 * Source:  apps/desktop/src/components/assistant-ui/thread/transcript-opening.tsx
 * Commit:  d8778557d325ba4ad5c7da02ec9717c7e7b72e66 (v1.1.2)
 * License: MIT — Copyright (c) 2025 Nous Research (LICENSE.donor)
 * Edits: none
 */
import { type BranchForkInfo, BranchForkMarker } from './fork-marker'
import { VoiceCallLines } from './voice-spoken-lines'

/** What opens the transcript, above its first row: an empty branch's fork marker, and what a
 *  voice call said in the chat before its first prompt (`callLines`: that prompt is on screen). */
export function TranscriptOpening({
  callLines,
  fork,
  renderEmpty
}: {
  callLines: boolean
  fork: BranchForkInfo | null
  renderEmpty: boolean
}) {
  return (
    <>
      <BranchForkMarker fork={fork} visible={renderEmpty} />
      {callLines && <VoiceCallLines />}
    </>
  )
}
