/**
 * Vendored from Hermes Desktop — do not refactor. See donor/README.md.
 * Source:  apps/desktop/src/components/ui/preview-document-frame.tsx
 * Commit:  d8778557d325ba4ad5c7da02ec9717c7e7b72e66 (v1.1.2)
 * License: MIT — Copyright (c) 2025 Nous Research (LICENSE.donor)
 * Edits: none
 */
import { type IframeHTMLAttributes, type RefObject, useCallback, useEffect, useRef } from 'react'

import { browserBootstrap, endpointUrl } from '@/lib/browser-transport'
import { isBrowserHostedDesktop } from '@/lib/platform'

interface PreviewDocumentFrameProps extends IframeHTMLAttributes<HTMLIFrameElement> {
  frameRef?: RefObject<HTMLIFrameElement | null>
  srcDoc: string
}

/** A served preview gets its own CSP; srcdoc would inherit the renderer's. */
export function PreviewDocumentFrame({ frameRef, srcDoc, sandbox, ...props }: PreviewDocumentFrameProps) {
  const localFrame = useRef<HTMLIFrameElement>(null)
  const frame = frameRef ?? localFrame
  const browser = isBrowserHostedDesktop()
  const src = browser ? endpointUrl('/assets/webapp-preview.html', browserBootstrap()?.basePath || '').href : undefined
  const scripts = sandbox === 'allow-scripts'

  const send = useCallback(() => {
    if (browser) {
      frame.current?.contentWindow?.postMessage({ type: 'hermes-preview-document', html: srcDoc, scripts }, '*')
    }
  }, [browser, frame, srcDoc, scripts])

  useEffect(send, [send])

  if (!browser) {
    return <iframe {...props} ref={frame} sandbox={sandbox} srcDoc={srcDoc} />
  }

  return <iframe {...props} onLoad={send} ref={frame}
    referrerPolicy="no-referrer" sandbox="allow-scripts" src={src} />
}
