// Task T138 (UR55): links and images of an answer that name a file by a path the transcript
// cannot show by itself. Streamdown hardens the rendered page: a relative address
// (`workspace/plan.xlsx`) became «[blocked]», and an address with plain spaces — how models
// write Russian file names — is no link in CommonMark at all and stayed as raw text.
//
// The plugin runs on the parsed markdown before that and gives such an address the form the
// donor's own link table already understands: `#preview/<path>` for a file, or our
// `#aec-image/<path>` for an image to be shown in place. Absolute paths without spaces are
// rewritten by the donor earlier (`lib/markdown-preprocess.ts`) and do not reach it.

import {
  mediaDisplayLabel,
  mediaMarkdownHref,
  mediaPathFromMarkdownHref
} from '../../donor/lib/media'

import { IMAGE_FILE as IMAGE, namedFile } from './file-kinds-pure'
import { endsWithFileName, pathContinuation } from './media-path-pure'

/** A scheme (`https:`, `mailto:`) — not a drive letter. */
const SCHEME = /^[a-z][a-z0-9+.-]+:/i
const IMAGE_HREF = '#aec-image/'
/** `[label](target with spaces)`, also `![…](…)`; one pair of brackets inside is allowed. */
const RAW_LINK = /(!?)\[([^\]\n]*)\]\(<?((?:[^()<>\n]|\([^()\n]*\))+)>?(?:\s+"[^"\n]*")?\)/g

export interface MdNode {
  alt?: string | null
  children?: MdNode[]
  type: string
  url?: string
  value?: string
}

function decoded(target: string): string {
  try {
    return decodeURIComponent(target)
  } catch {
    return target
  }
}

/** The file a link names, or null when it is an address, an anchor or anything else. */
function fileTarget(url: string): string | null {
  const raw = url.trim()
  if (raw === '' || raw.startsWith('#') || raw.startsWith('//') || SCHEME.test(raw)) return null
  return namedFile(decoded(raw))
}

const isAbsolutePath = (path: string): boolean => /^(?:[a-z]:)?[\\/]/i.test(path)

function hrefFor(target: string, image: boolean): string {
  return `${image ? IMAGE_HREF : '#preview/'}${encodeURIComponent(target).replace(/[()~]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`)}`
}

const nameOf = (path: string): string => path.split(/[\\/]/).filter(Boolean).pop() ?? path

function link(label: string, target: string, image: boolean): MdNode {
  return {
    type: 'link',
    url: hrefFor(target, image),
    children: [{ type: 'text', value: label.trim() || nameOf(target) }]
  }
}

/** Links a text still holds because their address has spaces. */
function splitText(value: string): MdNode[] | null {
  const parts: MdNode[] = []
  let at = 0
  for (const match of value.matchAll(RAW_LINK)) {
    const target = /\s/.test(match[3]) ? fileTarget(match[3]) : null
    if (!target) continue
    if (match.index > at) parts.push({ type: 'text', value: value.slice(at, match.index) })
    parts.push(link(match[2], target, IMAGE.test(target)))
    at = match.index + match[0].length
  }
  if (parts.length === 0) return null
  if (at < value.length) parts.push({ type: 'text', value: value.slice(at) })
  return parts
}

/** A `MEDIA:` link the donor cut at a space, mended with the rest of its line (owner's
 *  remark 2026-12-21, `media-path-pure.ts`). The text after the link loses what moved. */
function mendCutMedia(children: MdNode[]): void {
  for (let at = 0; at < children.length - 1; at += 1) {
    const node = children[at]
    const next = children[at + 1]
    if (node.type !== 'link' || next.type !== 'text' || !next.value) continue
    const path = mediaPathFromMarkdownHref(node.url)
    if (!path || !isAbsolutePath(path) || endsWithFileName(path)) continue
    const rest = pathContinuation(next.value)
    if (!rest) continue
    const full = path + rest
    node.url = mediaMarkdownHref(full)
    node.children = [{ type: 'text', value: mediaDisplayLabel(full).replace(/\\(.)/g, '$1') }]
    next.value = next.value.slice(rest.length)
    if (next.value === '') children.splice(at + 1, 1)
  }
}

export function remarkProjectFiles() {
  return (tree: MdNode): void => {
    const visit = (node: MdNode): void => {
      if (!node.children) return
      mendCutMedia(node.children)
      node.children = node.children.flatMap((child): MdNode[] => {
        if (child.type === 'text' && child.value?.includes('](')) {
          return splitText(child.value) ?? [child]
        }
        if (child.type === 'image' && child.url) {
          const target = fileTarget(child.url)
          return target && IMAGE.test(target) ? [link(child.alt ?? '', target, true)] : [child]
        }
        if (child.type === 'link' && child.url) {
          const target = fileTarget(child.url)
          // An absolute path here came past the donor's own rewriting only when it has spaces.
          if (target && (!isAbsolutePath(target) || /\s/.test(target))) {
            child.url = hrefFor(target, IMAGE.test(target))
          }
        }
        visit(child)
        return [child]
      })
    }
    visit(tree)
  }
}

/** The image file of an `#aec-image/` link, or null for any other link. */
export function projectImageFromHref(href: string | undefined): string | null {
  return href?.startsWith(IMAGE_HREF) ? decoded(href.slice(IMAGE_HREF.length)) : null
}
