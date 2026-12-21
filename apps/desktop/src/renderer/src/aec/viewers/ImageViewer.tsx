// A picture of the project or of a source in the document window (task T138): the project tree
// offered only «Показать в проводнике» for it.

import { useStore } from '@nanostores/react'
import { useEffect, useState } from 'react'

import { useAecT } from '../../shared/i18n'

import { ViewerHeader } from './ViewerHeader'
import { $openDocument } from './viewer-store'

const mimeOf = (relPath: string): string => {
  const ext = relPath.split('.').pop()!.toLowerCase()
  return `image/${ext === 'svg' ? 'svg+xml' : ext === 'jpg' ? 'jpeg' : ext}`
}

export function ImageViewer(): React.JSX.Element | null {
  const t = useAecT()
  const request = useStore($openDocument)
  const [state, setState] = useState<{ error?: string; token: number; url?: string }>({ token: 0 })

  useEffect(() => {
    if (!request) return
    let cancelled = false
    let url: string | undefined
    void window.aecpilot.readDocument(request.relPath, request.sourceId).then((result) => {
      if (cancelled) return
      if (!result.ok) return setState({ error: result.error, token: request.token })
      url = URL.createObjectURL(
        new Blob([result.bytes as BlobPart], { type: mimeOf(request.relPath) })
      )
      setState({ token: request.token, url })
    })
    return () => {
      cancelled = true
      if (url) URL.revokeObjectURL(url)
    }
  }, [request])

  if (!request) return null
  const settled = state.token === request.token

  return (
    <div className="flex h-full flex-col">
      <ViewerHeader relPath={request.relPath} />
      <div className="grid min-h-0 flex-1 place-items-center overflow-auto p-3 text-sm">
        {!settled ? (
          <div className="text-muted-foreground">{t('viewer.opening')}</div>
        ) : state.error ? (
          <div className="text-destructive">{t('viewer.failed', state.error)}</div>
        ) : (
          <img
            alt={request.relPath}
            className="max-h-full max-w-full object-contain"
            data-testid="image-viewer"
            src={state.url}
          />
        )}
      </div>
    </div>
  )
}
