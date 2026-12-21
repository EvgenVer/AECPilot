// Task T138 (UR55): a file of this computer opened from the window — «Открыть изображение» in
// an answer, a row of the library, a picture in the project tree. The donor hands all of them
// to `openExternal`; ours gives the OS browser only web addresses (`external-link-policy.ts`),
// so every such click silently did nothing. Here the file opens inside the program by its
// type: a document in the document window, anything else in the preview. Only files of the
// project and its sources open; any other answers why not.

import { filePathFromMediaPath } from '../../donor/lib/media'
import { notifyError } from '../../donor/store/notifications'
import { openPreview } from '../../donor/store/preview'
import { aecT } from '../../shared/i18n/aec-translate'

import { documentTargetFromHref } from './document-link-pure'
import { IMAGE_FILE } from './file-kinds-pure'
import { openDocument } from './viewer-store'

/** `file:` addresses, drive, UNC, rooted and dotted paths; never `https:` or `mailto:`. */
export function isLocalFileTarget(target: string): boolean {
  return /^(?:file:|[a-z]:[\\/]|[\\/]|\.{1,2}[\\/])/i.test(target.trim())
}

export async function openLocalFile(target: string): Promise<void> {
  const path = filePathFromMediaPath(target.trim())
  try {
    const place = await window.aecpilot.locateDocument(path)
    if (!place.ok) throw new Error(place.error)
    if (!documentTargetFromHref(path) && (IMAGE_FILE.test(path) || /\.html?$/i.test(path))) {
      const preview = await window.hermesDesktop?.normalizePreviewTarget?.(path)
      if (!preview) throw new Error(path)
      openPreview(preview)
      return
    }
    // The document window names a format it cannot show and offers the folder instead.
    openDocument({ locator: {}, relPath: place.relPath, sourceId: place.sourceId })
  } catch (error: unknown) {
    notifyError(error, aecT('viewer.openFailed'))
  }
}
