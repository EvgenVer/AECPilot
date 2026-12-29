// Task T151 (UR80): the text of a project document as the core's export can write it to Word.
//
// The core's converter reads a narrow Markdown and refuses the WHOLE report over one link it
// cannot carry: a citation of a source, a link to a project file, a picture of another folder,
// a bibliography number without a web address. In our documents these are ordinary, and none of
// them can be opened from Word anyway, so each becomes the words a reader would see. The file on
// disk is not touched: only the exported copy differs.

import { citationLabel, parseCitations } from '../citations/citation-pure'

const FENCE = /^ {0,3}(`{3,}|~{3,})/
const CITATION_LINK = /\\?\[?(\[src:[^\][]*\])\]?\(#cite\)/g
const WIKI = /!?\[\[([^[\]\n|]+)(?:\|([^[\]\n]*))?\]\]/g
const LINK =
  /(!?)\[([^[\]]*)\]\(\s*(?:<([^<>]*)>|((?:[^()<>\s]|\([^()\s]*\))*))(?:\s+(?:"[^"]*"|'[^']*'))?\s*\)/g
const WEB = /^https?:\/\/[^/\s]/i
/** What the converter puts into Word (`report_export.py::IMAGE_TYPES`). */
const PICTURE = /\.(png|jpe?g|gif|bmp)$/i
const SOURCES_HEADING = /^(?:#{1,6}\s+)?(?:sources|references)\s*:?\s*$/i
/** An invisible mark that keeps «[3]» from being read as a numbered web source. */
const JOINER = '\u2060'

function decoded(target: string): string {
  try {
    return decodeURIComponent(target)
  } catch {
    return target
  }
}

/** A picture the converter accepts: a file beside the report or deeper, named plainly. */
function picture(alt: string, target: string): string {
  const path = decoded(target).replaceAll('\\', '/').replace(/^\.\//, '')
  const inside = !path.startsWith('/') && !path.includes(':') && !path.split('/').includes('..')
  return inside && PICTURE.test(path) && !/[<>]/.test(path) ? `![${alt}](<${path}>)` : alt
}

/** Numbers of `[n]` that do have a web address in the report, as the converter looks for them. */
function numberedSources(lines: string[]): Set<string> {
  const found = new Set<string>()
  let inSources = false
  for (const line of lines) {
    if (SOURCES_HEADING.test(line.trim())) inSources = true
    else if (/^ {0,3}#{1,6}\s/.test(line)) inSources = false
    const entry = /^\s*(?:\[(\^?)(\d+)\]:?|(\d+)[.)])\s+<?https?:\/\//.exec(line)
    if (entry && (inSources || entry[1])) found.add(entry[2] ?? entry[3])
  }
  return found
}

/** `\- 5 °C`, `1\. Бетон`, `\# 12`: text the editor escaped so that it opens no list or heading. */
const ESCAPED_OPENER = /^(\s*(?:>\s*)*)(?=\\[-+#>~]|\d{1,9}\\[.)]|\\_)/

function prose(text: string, sources: Set<string>, pageAbbr: string, first: boolean): string {
  let out = (first ? text.replace(ESCAPED_OPENER, `$1${JOINER}`) : text)
    .replace(/<br\s*\/?>/gi, ' ')
    // The editor escapes punctuation; the converter would print the backslash. `*`, `|` and the
    // backtick keep theirs: without it they would start formatting.
    .replace(/\\([[\]()_#.!~<>&+-])/g, '$1')
    .replace(CITATION_LINK, '$1')
  for (const citation of parseCitations(out).reverse()) {
    out = `${out.slice(0, citation.start)}(${citationLabel(citation, pageAbbr)})${out.slice(citation.end)}`
  }
  return out
    .replace(WIKI, (_, target: string, label?: string) => label?.trim() || target.trim())
    .replace(LINK, (whole, mark: string, label: string, angle?: string, plain?: string) => {
      const target = (angle ?? plain ?? '').trim()
      if (mark) return picture(label, target)
      return WEB.test(target) && label.trim() ? whole : label
    })
    .replace(/\[(\^?)(\d+)\](?!\()/g, (whole, foot: string, id: string) =>
      sources.has(id) ? whole : `[${JOINER}${foot}${id}]`
    )
    .replace(/\](?=\[(?!\^?\d+\]))/g, `]${JOINER}`)
}

/** `markdown` — the document without its YAML header. */
export function reportText(markdown: string, pageAbbr: string): string {
  const lines = markdown.split(/\r?\n/)
  const sources = numberedSources(lines)
  let fence: null | string = null

  return lines
    .map((line) => {
      const mark = FENCE.exec(line)?.[1]
      if (fence) {
        if (mark && mark[0] === fence[0] && mark.length >= fence.length) fence = null
        return line
      }
      if (mark) {
        fence = mark
        return line
      }
      // Code in backticks is an example, not a link.
      return line
        .split(/((`+).+?\2)/)
        .filter((_, index) => index % 3 !== 2)
        .map((part, index) => (index % 2 ? part : prose(part, sources, pageAbbr, index === 0)))
        .join('')
    })
    .join('\n')
}
