/**
 * Vendored from Hermes Desktop — do not refactor. See donor/README.md.
 * Source:  apps/desktop/src/app/session/hooks/use-prompt-actions/upload-server-image.ts
 * Commit:  0d1146454c1f98757ec420f14ab480c29dc8367e (v1.0.3)
 * License: MIT — Copyright (c) 2025 Nous Research (LICENSE.donor)
 * Edits: none
 */
import { hermesApi } from '@/api/client'
import type { ComposerAttachment } from '@/store/composer'
import { $activeGatewayProfile } from '@/store/profile'
import { $connection } from '@/store/session'

import { connectionAuthorityKey, type SubmissionDestination } from './submission-destination'

/**
 * Upload an image attachment over HTTP for a server-owned composer queue.
 * Pin HTTP to the same owner before the native byte read yields. Images are
 * immutable admission payloads, never legacy agent.pending_images.
 */
export async function uploadServerOwnedImage(
  attachment: ComposerAttachment,
  destination: SubmissionDestination,
  path: string,
  label: string,
  sessionId: string
): Promise<ComposerAttachment> {
  const owner = destination.owner
  const ownerObj = typeof owner === 'object' && owner ? owner : null
  const rawConnectionId = ownerObj ? ownerObj.connectionId : destination.source.connectionId
  const mode = ownerObj?.mode ?? destination.connectionMode
  const connectionId = rawConnectionId || (mode === 'remote' ? undefined : 'local')

  // Unnamed remote primaries have no registry connectionId to pin on hermesApi;
  // validate against the submission-start authority before reading bytes and
  // before POSTing so a primary switch mid-submission never sends an image to a
  // different backend.
  const assertUnnamedPrimaryUnchanged = () => {
    if (connectionId === undefined && connectionAuthorityKey($connection.get()) !== destination.connectionAuthority) {
      throw new Error('Submission destination changed; retry from the original session')
    }
  }

  assertUnnamedPrimaryUnchanged()

  const profile =
    typeof owner === 'object' && owner ? owner.targetProfile || owner.profile : owner || destination.source.profile || $activeGatewayProfile.get()

  const dataUrl = attachment.previewUrl?.includes(';base64,')
    ? attachment.previewUrl
    : await window.hermesDesktop?.readFileDataUrl(path)

  if (!dataUrl) {
    throw new Error(`Could not read ${label}`)
  }

  assertUnnamedPrimaryUnchanged()

  const result = await hermesApi<{ path: string; mime_type: string }>({
    method: 'POST',
    path: '/api/chat/image-upload',
    connectionId,
    profile,
    body: { data_url: dataUrl, filename: label }
  })

  return {
    ...attachment,
    path: result.path,
    mime: result.mime_type,
    attachedSessionId: sessionId,
    uploadState: undefined
  }
}
