// Task T138 (UR55): an image of an answer named by a relative path. It is resolved against
// the chat's folder — the one the agent worked in — and shown by the donor's own image
// component, which reads absolute paths only.

import { useStore } from '@nanostores/react'

import { useSessionView } from '../../donor/app/chat/session-view'
import { MarkdownImage } from '../../donor/components/assistant-ui/markdown-text'

import { absoluteFrom } from './document-link-pure'

export function ProjectImage({ alt, target }: { alt: string; target: string }): React.JSX.Element {
  const cwd = useStore(useSessionView().$cwd)
  return <MarkdownImage alt={alt} src={absoluteFrom(cwd, target)} />
}
