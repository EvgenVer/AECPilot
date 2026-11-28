// Which file a task attachment points at (task T101, UR59).
//
// A person picks files in the system dialog; a task keeps only where the file is — a
// path inside the project (`source: "project"`) or inside one of the project's connected
// sources (the source id) — and never copies or changes the file itself. A file outside
// both is refused: the task could not find it on another machine of the same project.

import path from 'node:path'

import type { TaskAttachment } from '../../shared/workbench'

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
  const root =
    attachment.source === 'project'
      ? vaultPath
      : sources.find((source) => source.id === attachment.source)?.root_path
  if (!root) return null
  const file = path.resolve(root, ...attachment.path.split('/'))
  return inside(root, file) === null ? null : file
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

/** File types Windows runs rather than shows (review T107): an attachment the agent
 *  set could point at a script, and «open» would run it. These are shown in their
 *  folder instead. */
const RUNS = new Set([
  'exe',
  'com',
  'bat',
  'cmd',
  'ps1',
  'psm1',
  'vbs',
  'vbe',
  'js',
  'jse',
  'wsf',
  'wsh',
  'msi',
  'msp',
  'scr',
  'pif',
  'lnk',
  'url',
  'hta',
  'cpl',
  'reg',
  'jar',
  'appref-ms',
  'application',
  'msc',
  'gadget',
  'inf',
  'scf',
  'settingcontent-ms'
])

export function runsWhenOpened(file: string): boolean {
  const dot = file.lastIndexOf('.')
  return dot >= 0 && RUNS.has(file.slice(dot + 1).toLowerCase())
}
