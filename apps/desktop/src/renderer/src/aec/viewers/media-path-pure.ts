// Owner's remark 2026-12-21: a file the agent delivers as `MEDIA:<path>` in a folder whose
// name has a space («…\Расчёты КЖ\Узлы\рамка.dwg») would not open — «Файла нет на диске».
//
// The donor reads a path with spaces after `MEDIA:` only up to an extension from its own list
// (`lib/chat-messages/parts.ts`, mirrored from the core), and that list has no drawing formats:
// `.dwg`, `.dxf`, `.ifc`, `.rvt` and the like. Such a path is cut at its first space, and the
// card names the folder «…\Расчёты», which is not a file. The list lives in a vendored file
// (no allowed edit), so the cut is mended after it: the rest of the line up to the first name
// with an extension belongs to the path.

/** A name ends here: a dot, a letter, then letters or digits, and no more path after it. */
const ENDS_WITH_FILE = /\.[\p{L}][\p{L}\p{N}]{0,9}$/u

/** Whether a path already ends with a file name (`рамка.dwg`), not with a folder. */
export function endsWithFileName(path: string): boolean {
  return ENDS_WITH_FILE.test(path)
}

/**
 * The rest of a path cut at a space: the shortest start of `rest` (the text right after the
 * cut, beginning with the space) that ends with a file name followed by the end of the text,
 * a space or sentence punctuation. `null` when the line holds no such name.
 */
export function pathContinuation(rest: string): string | null {
  const line = rest.split('\n')[0] ?? ''
  if (!/^[^\S\n]/.test(line)) return null
  for (const match of line.matchAll(
    /\.[\p{L}][\p{L}\p{N}]{0,9}(?=$|[\s`"'*_,;:!?)\]}]|\.(?:\s|$))/gu
  )) {
    const end = (match.index ?? 0) + match[0].length
    const part = line.slice(0, end)
    // The name must close a path segment, not sit inside one (`a.b/c`).
    if (/[\\/]$/.test(part)) continue
    return part
  }
  return null
}

const isAbsolute = (path: string): boolean => /^(?:[a-z]:)?[\\/]/i.test(path)

/**
 * The whole path a `MEDIA:` tag named, from the start the donor kept (`cut`) and the text
 * right after it (`rest`), or `null` when nothing is to be mended. A start that already reads
 * as a file name (`рамка.dwg` — or a folder `ул.Ленина`) is continued only by more path: a
 * separator before the file name and no second path starting in it. Review 2026-12-21.
 */
export function mendedPath(cut: string, rest: string): string | null {
  if (!isAbsolute(cut)) return null
  const more = pathContinuation(rest)
  if (!more) return null
  if (/(?:^|\s)(?:[a-z]:[\\/]|[\\/]{2})/i.test(more)) return null
  if (endsWithFileName(cut) && !/[\\/]/.test(more)) return null
  return cut + more
}

/** Full paths the `MEDIA:` tags of a text name, mended where the donor cuts them. */
export function mediaTagPaths(text: string): string[] {
  const found: string[] = []
  for (const match of text.matchAll(
    /MEDIA:\s*(?:`([^`\n]+)`|"([^"\n]+)"|'([^'\n]+)'|([^\s`"']+))/g
  )) {
    const quoted = match[1] ?? match[2] ?? match[3]
    let path = quoted?.trim() ?? ''
    if (!quoted) {
      const bare = match[4] ?? ''
      const rest = text.slice((match.index ?? 0) + match[0].length)
      path = mendedPath(bare, rest) ?? bare.replace(/[.,;:!?]+$/, '')
    }
    if (path && endsWithFileName(path) && !found.includes(path)) found.push(path)
  }
  return found
}
