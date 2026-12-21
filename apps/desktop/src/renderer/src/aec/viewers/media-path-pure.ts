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

/** Full paths of the `MEDIA:` lines of a text: a line that holds the tag alone. */
export function mediaLinePaths(text: string): string[] {
  const found: string[] = []
  for (const line of text.split('\n')) {
    const match = /^[\t ]*[`"']?MEDIA:\s*(.+?)[`"']?[\t ]*$/.exec(line)
    if (!match) continue
    const path = match[1].replace(/^[`"']|[`"']$/g, '').trim()
    if (path && endsWithFileName(path) && !found.includes(path)) found.push(path)
  }
  return found
}
