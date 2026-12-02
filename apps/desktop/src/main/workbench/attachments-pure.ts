// Which file a task attachment points at (task T101, UR59).
//
// A person picks files in the system dialog; a task keeps only where the file is — a
// path inside the project (`source: "project"`) or inside one of the project's connected
// sources (the source id) — and never copies or changes the file itself. A file outside
// both is refused: the task could not find it on another machine of the same project.

import path from 'node:path'

import type { TaskAttachment } from '../../shared/workbench'
import { isNetworkPath } from '../document-locate-pure'

export interface SourceRoot {
  id: string
  root_path: string
}

function inside(root: string, file: string): string | null {
  const rel = path.relative(path.resolve(root), path.resolve(file))
  if (!rel || rel.startsWith('..') || path.isAbsolute(rel)) return null
  return rel.split(path.sep).join('/')
}

/** The attachment for `file`, or null when it is neither in the project nor in a source.
 *  The project wins over a source that happens to contain it; `.aecpilot/` never counts. */
export function attachmentFor(
  file: string,
  vaultPath: string,
  sources: readonly SourceRoot[]
): TaskAttachment | null {
  const inProject = inside(vaultPath, file)
  if (inProject !== null) {
    return inProject === '.aecpilot' || inProject.startsWith('.aecpilot/')
      ? null
      : { source: 'project', path: inProject }
  }
  for (const source of sources) {
    const rel = inside(source.root_path, file)
    if (rel !== null) return { source: source.id, path: rel }
  }
  return null
}

/** The list with `added` appended, without repeating an attachment already there. */
export function mergeAttachments(
  current: readonly TaskAttachment[],
  added: readonly TaskAttachment[]
): TaskAttachment[] {
  const seen = new Set(current.map((item) => `${item.source}\n${item.path}`))
  const out = [...current]
  for (const item of added) {
    const key = `${item.source}\n${item.path}`
    if (seen.has(key)) continue
    seen.add(key)
    out.push(item)
  }
  return out
}

/** The absolute path of an attachment, or null when its source is gone or the path
 *  would leave its root. */
export function attachmentPath(
  attachment: TaskAttachment,
  vaultPath: string,
  sources: readonly SourceRoot[]
): string | null {
  const root = attachmentRoot(attachment, vaultPath, sources)
  if (!root) return null
  const file = path.resolve(root, ...attachment.path.split('/'))
  return inside(root, file) === null ? null : file
}

/** A path the window says the person dropped on a card (stage 5 security review): never a
 *  network path — resolving `\\host\share` sends the Windows sign-in hash to that host —
 *  and never inside the program's own data (keys, sign-ins, the agent's profile), which
 *  must not be copied into a project the agent and sync can read. */
export function droppedFileAllowed(
  file: string,
  forbiddenRoots: readonly string[],
  realPath: (p: string) => string = (p) => p
): boolean {
  if (isNetworkPath(file) || !path.isAbsolute(file)) return false
  // Full review 2026-12-02 (M3): the copy follows links and a short name (`MYPROG~1`)
  // names the same folder, so both the file and the roots are compared as they really are,
  // and as they are written.
  const files = [path.resolve(file), path.resolve(realPath(file))]
  if (isNetworkPath(files[1])) return false
  const roots = forbiddenRoots.flatMap((root) => [path.resolve(root), path.resolve(realPath(root))])
  return roots.every((root) =>
    files.every((one) => {
      const rel = path.relative(root, one)
      return rel.startsWith('..') || path.isAbsolute(rel)
    })
  )
}

/** The folder an attachment is relative to: the project or its source, or null for a
 *  source the project no longer has. */
export function attachmentRoot(
  attachment: Pick<TaskAttachment, 'source'>,
  vaultPath: string,
  sources: readonly SourceRoot[]
): string | null {
  return attachment.source === 'project'
    ? vaultPath
    : (sources.find((source) => source.id === attachment.source)?.root_path ?? null)
}

/** Where a file from outside the project is copied when attached (UR59): the project's
 *  `attachments/<task id>/`, under its own name, or `name (2).ext` and so on when a
 *  different file of that name is already there. Returns the path inside the project. */
export function copyTarget(taskId: string, file: string, taken: (rel: string) => boolean): string {
  const cleaned = taskId.replace(/[^\p{L}\p{N}_.-]/gu, '_')
  const safeId = /^\.*$/.test(cleaned) ? 'task' : cleaned
  const ext = path.extname(file)
  const stem = path.basename(file, ext) || 'file'
  for (let n = 1; ; n += 1) {
    const name = n === 1 ? `${stem}${ext}` : `${stem} (${n})${ext}`
    const rel = `attachments/${safeId}/${name}`
    if (!taken(rel)) return rel
  }
}

/** File types an attachment opens in the program the OS gives them (review T107, stage 5
 *  security review): documents, drawings, models, tables, pictures, media and archives.
 *  The rule is an allowlist — a blocklist of what Windows runs (exe, scripts, macro
 *  documents, disk images that mount, help files, search links…) always misses one, and an
 *  attachment the agent set could point at it. Everything else is shown in its folder. */
const DOCUMENTS = new Set([
  // documents and tables (no macro formats: docm, xlsm, pptm stay out)
  'pdf',
  'xps',
  'oxps',
  'doc',
  'docx',
  'rtf',
  'odt',
  'txt',
  'md',
  'csv',
  'tsv',
  'xls',
  'xlsx',
  'ods',
  'ppt',
  'pptx',
  'odp',
  'vsd',
  'vsdx',
  'mpp',
  'eml',
  'msg',
  'json',
  'xml',
  // drawings and models
  'dwg',
  'dxf',
  'dwf',
  'dwfx',
  'dgn',
  'ifc',
  'rvt',
  'rfa',
  'nwd',
  'nwc',
  'nwf',
  'skp',
  'step',
  'stp',
  'igs',
  'iges',
  'stl',
  'obj',
  'lir',
  'spr',
  'sli',
  'fea',
  // pictures
  'png',
  'jpg',
  'jpeg',
  'gif',
  'bmp',
  'tif',
  'tiff',
  'webp',
  'heic',
  'svg',
  // media
  'mp4',
  'mov',
  'avi',
  'mkv',
  'wmv',
  'mp3',
  'wav',
  'm4a',
  'ogg',
  // archives — Explorer opens them as folders
  'zip',
  '7z',
  'rar'
])

/** True when `file` opens in its own program; false — show it in its folder instead. A
 *  colon after the drive (`report.exe::$DATA`, an NTFS stream) is never a document. */
export function opensAsDocument(file: string): boolean {
  const name = path.basename(file)
  if (name.includes(':')) return false
  const dot = name.lastIndexOf('.')
  return dot > 0 && DOCUMENTS.has(name.slice(dot + 1).toLowerCase())
}
