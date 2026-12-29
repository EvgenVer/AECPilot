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
import { mendedPath } from './media-path-pure'

/** A scheme (`https:`, `mailto:`) — not a drive letter. */
const SCHEME = /^[a-z][a-z0-9+.-]+:/i
const IMAGE_HREF = '#aec-image/'
/** `[label](target with spaces)`, also `![…](…)`; one pair of brackets inside is allowed. */
const RAW_LINK = /(!?)\[([^\]\n]*)\]\(<?((?:[^()<>\n]|\([^()\n]*\))+)>?(?:\s+"[^"\n]*")?\)/g

export interface MdNode {
  alt?: string | null
  children?: MdNode[]
  /** Where the node stands in the text of the answer. */
  position?: { end: { offset?: number }; start: { offset?: number } }
  type: string
  url?: string
  value?: string
}

/** An encoded address has no spaces; in one that has them `%20` belongs to the name (T159). */
function decoded(target: string): string {
  if (/\s/.test(target)) return target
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

/** The agent's own words of a link, when it has any. */
const labelOf = (node: MdNode): Pick<MdNode, 'children'> =>
  node.children?.length ? { children: node.children } : {}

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
    if (!path) continue
    const full = mendedPath(path, next.value)
    if (!full) continue
    const rest = full.slice(path.length)
    node.url = mediaMarkdownHref(full)
    node.children = [{ type: 'text', value: mediaDisplayLabel(full).replace(/\\(.)/g, '$1') }]
    next.value = next.value.slice(rest.length)
    if (next.value === '') children.splice(at + 1, 1)
  }
}

/** The donor's preprocessing puts `\\` before a lone `~`; the path has none. */
const asWritten = (source: string): string => source.replace(/\\~/g, '~')

function mediaLink(path: string): MdNode {
  return {
    type: 'link',
    url: mediaMarkdownHref(path),
    children: [{ type: 'text', value: mediaDisplayLabel(path).replace(/\\(.)/g, '$1') }]
  }
}

/** T159: the same mending from the text of the answer itself. A folder name may hold what
 *  markdown reads as marks («Папка_с_чертой_», «Том [1]», `Узлы\(2)`), and then the rest of the
 *  path is spread over several nodes. Also a tag the donor left as text: its path starts with
 *  a word that alone names nothing («MEDIA:Отчёт КР/Записка.docx»). */
function mendFromSource(children: MdNode[], source: string): void {
  for (let at = 0; at < children.length; at += 1) {
    const node = children[at]
    const from = node.position?.start.offset
    const to = node.position?.end.offset
    if (from === undefined || to === undefined) continue

    let start: string
    let after: number
    let before: MdNode[] = []
    if (node.type === 'link') {
      const path = mediaPathFromMarkdownHref(node.url)
      if (!path) continue
      start = path
      after = to
    } else if (node.type === 'text') {
      const tag = /MEDIA:[^\S\n]*([^\s`"']['\p{L}\p{N}]*[^\s`"]*)/u.exec(source.slice(from, to))
      if (!tag) continue
      start = tag[1]
      after = from + tag.index + tag[0].length
      const lead = node.value?.slice(0, node.value.indexOf('MEDIA:')) ?? ''
      if (lead) before = [{ type: 'text', value: lead }]
    } else continue

    const last = children.at(-1)?.position?.end.offset ?? to
    const rest = source.slice(after, last)
    const full = mendedPath(start, asWritten(rest))
    if (!full) continue
    // The end of the path in the source, where every `\~` is one character longer.
    let left = full.length - start.length
    let end = after
    while (left > 0) {
      end += source.startsWith('\\~', end) ? 2 : 1
      left -= 1
    }
    const covered = children.findIndex((one) => (one.position?.end.offset ?? 0) >= end)
    if (covered < 0) continue
    const tail = children[covered]
    const tailEnd = tail.position?.end.offset ?? end
    const remains = asWritten(source.slice(end, tailEnd))
    const later: MdNode[] =
      remains === ''
        ? []
        : [
            {
              type: 'text',
              value: remains,
              position: { start: { offset: end }, end: { offset: tailEnd } }
            }
          ]
    children.splice(at, covered - at + 1, ...before, mediaLink(full), ...later)
    at += before.length
  }
}

/** Owner's remark 2026-12-29: `[Примечание](MEDIA:D:/…/a.txt)`. The donor turns the tag inside the
 *  brackets into a link of its own, and what stood around it stays in the answer as `[Примечание](`
 *  and `)`. The two become one link with the agent's words; it takes the brackets away. */
function unwrapMediaLinks(children: MdNode[]): void {
  for (let at = 1; at < children.length - 1; at += 1) {
    const node = children[at]
    const before = children[at - 1]
    const after = children[at + 1]
    if (node.type !== 'link' || before.type !== 'text' || after.type !== 'text') continue
    const path = mediaPathFromMarkdownHref(node.url)
    const open = /\]\(<?$/.exec(before.value ?? '')
    const close = /^>?\)/.exec(after.value ?? '')
    if (!path || !open || !close) continue

    // The bracket that opens the words of the link, maybe several nodes back («файл **КР**»).
    const words = [...children.slice(0, at - 1), text(before.value!.slice(0, open.index))]
    let depth = 1
    let first = words.length
    let bracket = -1
    while (first > 0 && bracket < 0) {
      first -= 1
      const value = words[first].type === 'text' ? (words[first].value ?? '') : ''
      for (let i = value.length - 1; i >= 0 && bracket < 0; i -= 1) {
        if (value[i] === ']') depth += 1
        else if (value[i] === '[' && (depth -= 1) === 0) bracket = i
      }
    }
    if (bracket < 0) continue

    const opening = words[first].value!
    const lead = opening.slice(0, bracket).replace(/!$/, '')
    const label = [text(opening.slice(bracket + 1)), ...words.slice(first + 1)].filter(
      (one) => one.type !== 'text' || one.value !== ''
    )
    node.url = mediaMarkdownHref(path.replace(/>$/, ''))
    if (label.length > 0) node.children = label
    after.value = after.value!.slice(close[0].length)
    const around = [...(lead ? [text(lead)] : []), node]
    children.splice(first, at - first + (after.value === '' ? 2 : 1), ...around)
    at = first + around.length - 1
  }
}

/** The same remark for `[Записка](<MEDIA:D:/…>)`: inside `<…>` the donor's link became a part of
 *  the address itself. */
const WRAPPED_MEDIA = /^\[(?:[^\]\\]|\\.)*\]\((#media:.*?)\)((?:[^\S\n].*)?)$/
function wrappedMediaPath(url: string): string | null {
  for (const one of [url, decoded(url)]) {
    const match = WRAPPED_MEDIA.exec(one)
    const path = match && mediaPathFromMarkdownHref(match[1])
    if (path) return (path + match[2]).trim()
  }
  return null
}

const text = (value: string): MdNode => ({ type: 'text', value })

export function remarkProjectFiles() {
  return (tree: MdNode, file?: { value?: unknown }): void => {
    const source = typeof file?.value === 'string' ? file.value : ''
    const visit = (node: MdNode): void => {
      if (!node.children) return
      if (source) mendFromSource(node.children, source)
      mendCutMedia(node.children)
      unwrapMediaLinks(node.children)
      node.children = node.children.flatMap((child): MdNode[] => {
        if (child.type === 'text' && child.value?.includes('](')) {
          return splitText(child.value) ?? [child]
        }
        if ((child.type === 'link' || child.type === 'image') && child.url) {
          const path = wrappedMediaPath(child.url)
          if (path)
            return [
              {
                ...link(child.alt ?? '', path, false),
                ...labelOf(child),
                url: mediaMarkdownHref(path)
              }
            ]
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
