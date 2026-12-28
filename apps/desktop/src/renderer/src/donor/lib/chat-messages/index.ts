/**
 * Vendored from Hermes Desktop — do not refactor. See donor/README.md.
 * Source:  apps/desktop/src/lib/chat-messages/index.ts
 * Commit:  d8778557d325ba4ad5c7da02ec9717c7e7b72e66 (v1.1.2)
 * License: MIT — Copyright (c) 2025 Nous Research (LICENSE.donor)
 * Edits: none
 */
export { sameAttachmentTurn } from './attachment-turn'
export { retireSupersededErrorCards } from './error-cards'
export { hiddenTurnMark, opensHiddenTurn } from './hidden-turn'
export { toChatMessages, userTurnAttachmentRefs } from './hydration'
export {
  appendAssistantTextPart,
  appendReasoningPart,
  assistantTextPart,
  branchableAt,
  branchRowSessions,
  chatMessageText,
  collectUnspokenTurnSpeech,
  completeOpenTimelineParts,
  dedupeRepeatedTextInParts,
  finalizeInterruptedMessages,
  lastTextPartText,
  mergeFinalAssistantText,
  messageRowIds,
  normalizeWs,
  partsText,
  reasoningPart,
  reasoningTextFromDetails,
  renderMediaTags,
  textPart,
  transcriptTipSession
} from './parts'
export type { UnspokenTurnSpeech } from './parts'
export { parsePluginCard } from './plugin-card'
export {
  branchGroupForUser,
  isLocalSystemNotice,
  preserveLocalAssistantErrors,
  preserveLocalSystemNotices,
  reconcileLocalAssistantTimeline,
  spliceOlderPreservedRows
} from './reconciliation'
export { heldSubmissionIds, storedSubmissionIds } from './submission-ids'
export { textFromUnknown, withStringText } from './text-coerce'
export {
  concatPartsByToolCall,
  hasUnresolvedToolCall,
  isRedeliveredToolEvent,
  isTurnPrompt,
  keepWaitingToolCallsRunning,
  markQueuedPromptStarted,
  parseStoredToolResult,
  QUESTION_CARD_TOOLS,
  queuedPromptAwaitsNextTurn,
  rearmRunningToolTail,
  restorePendingBlockingToolCall,
  restorePendingClarifyToolCall,
  sealOpenToolParts,
  settlePendingClarifyToolCall,
  stripPendingClarifyProjectionForCache,
  toolCallOwnerMessageId,
  toolEventOwnerMessageId,
  upsertToolPart,
  withUniqueToolCallIdsWithinMessage
} from './tool-parts'
export type { PendingClarifyProjection, SettledClarifyProjection } from './tool-parts'
export type { ChatMessage, ChatMessagePart, FailedTurnRetry, GatewayEventPayload, PluginCard, TimelinePartMetadata } from './types'
