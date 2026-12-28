/**
 * Vendored from Hermes Desktop — do not refactor. See donor/README.md.
 * Source:  apps/desktop/src/i18n/portal-composer-types.ts
 * Commit:  d8778557d325ba4ad5c7da02ec9717c7e7b72e66 (v1.1.2)
 * License: MIT — Copyright (c) 2025 Nous Research (LICENSE.donor)
 * Edits: none
 */
/** The simplified composer's copy contract (HADESK-378), kept out of the line-capped `types.ts`. */
export interface PortalComposerCopy {
  messageHermes: string
  /** The rotating starter lines, each rendered with this chat's agent display name. */
  portalPlaceholders: readonly ((agent: string) => string)[]
  talkToHermes: string
  dictate: string
  /** The dictation switch while it is on. */
  turnOffDictation: string
  cancelDictation: string
  stopAndSend: string
  dictationStarted: string
  dictationAdded: string
  dictationCanceled: string
  hermesWorking: string
  stopAnnouncement: string
  hermesListening: (agent: string) => string
  hermesTalking: (agent: string) => string
  announceListening: (agent: string) => string
  announceTalking: (agent: string) => string
  hermesMuted: (agent: string) => string
  voiceConversationEnded: string
  fileAdded: (name: string) => string
  voiceOptions: string
  voiceSettings: string
  wakeWordLabel: string
  wakeWordHint: (phrase: string) => string
  /** The ear listens but cannot hear these agents' phrases, e.g. "'Hey José' (Hermes)". */
  wakeWordUnspellable: (phrases: string) => string
  /** Two agents set one phrase; e.g. "'Hey Team' is also set for b; it opens a". */
  wakeWordPhraseTaken: (phrase: string, agent: string, winner: string) => string
  /** Armed, but `wake_word.enabled` could not be written. */
  wakeWordNotSaved: (reason: string) => string
  addFilesOrLinks: string
  filesAndPhotos: string
  link: string
  attachTipSimple: (paste: string) => string
  attachTipAdvanced: string
  moreOptions: string
  changeModel: string
  queuedForRun: string
}
