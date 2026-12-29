// Task T159 (UR87): the file an answer of the agent names, found on disk.
//
// The window only knows the words of the answer. The same words can mean several paths: a
// relative one may count from the chat's folder or from the project folder, `%20` may be an
// encoded space or a part of the name («Отчёт%20КР.docx» saved from a browser), and a model
// that has just written `Отчёт КР/Записка.docx` often names it `Записка.docx`. The disk tells
// which reading is right, so it is asked here, before anything says «нет файла».

import { promises as fs } from 'node:fs'
import { join, normalize, posix, relative, sep } from 'node:path'

import { resolveArtifactPath } from './artifact-files-pure'
import { isNetworkPath } from './document-locate-pure'

export type NamedFile =
  | {
      ok: true
      absPath: string
      /** `unchecked`: a network path outside the project, which is never touched unasked. */
      kind: 'directory' | 'file' | 'missing' | 'unchecked'
    }
  | { ok: false; error: string }

/** Service folders: their files are not documents of the answer. */
const SKIPPED = new Set(['.aecpilot', '.git', '.venv', '__pycache__', 'node_modules'])
/** The search by name stops here: a project folder may hold a whole archive of a site. */
const SEARCH_LIMIT = 20_000

function spellings(target: string): string[] {
  if (!/%[0-9a-f]{2}/i.test(target) || /^file:/i.test(target)) return [target]
  try {
    return [target, decodeURIComponent(target)]
  } catch {
    return [target]
  }
}

async function kindOf(absPath: string): Promise<'directory' | 'file' | null> {
  try {
    const info = await fs.stat(absPath)
    return info.isDirectory() ? 'directory' : info.isFile() ? 'file' : null
  } catch {
    return null
  }
}

/** The only file of the project whose path ends with `tail`; two such files are no answer. */
export async function findByTail(
  projectRoot: string,
  tail: string,
  limit = SEARCH_LIMIT
): Promise<string | null> {
  const wanted = `${sep}${normalize(tail).replace(/^(?:\.\.?[\\/])+/, '')}`.toLowerCase()
  if (wanted.length < 2 || wanted.endsWith(sep)) return null
  let found: string | null = null
  let seen = 0
  const queue = [projectRoot]
  while (queue.length > 0) {
    const folder = queue.shift() as string
    const entries = await fs.readdir(folder, { withFileTypes: true }).catch(() => [])
    for (const entry of entries) {
      seen += 1
      // Past the limit a second file of that name may stay unseen: no answer is the honest one.
      if (seen > limit) return null
      const path = join(folder, entry.name)
      if (entry.isDirectory()) {
        if (!SKIPPED.has(entry.name.toLowerCase())) queue.push(path)
      } else if (
        entry.isFile() &&
        `${sep}${relative(projectRoot, path)}`.toLowerCase().endsWith(wanted)
      ) {
        if (found) return null
        found = path
      }
    }
  }
  return found
}

/**
 * The file `target` names. `bases` are the folders a relative path may count from, the most
 * likely first; `mayTouch` says whether a path may be looked at on disk (a network path only
 * when it belongs to the project).
 */
export async function findNamedFile(
  target: unknown,
  bases: readonly (string | undefined)[],
  projectRoot: string | undefined,
  mayTouch: (absPath: string) => boolean
): Promise<NamedFile> {
  const folders = [...new Set(bases.filter((one): one is string => Boolean(one)))]
  const first = resolveArtifactPath(folders[0], target)
  if (!first.ok) return { ok: false, error: first.error }

  const names = spellings((target as string).trim())
  for (const base of folders.length > 0 ? folders : [undefined]) {
    for (const name of names) {
      const resolved = resolveArtifactPath(base, name)
      if (!resolved.ok) continue
      if (isNetworkPath(resolved.absPath) && !mayTouch(resolved.absPath)) {
        return { ok: true, absPath: resolved.absPath, kind: 'unchecked' }
      }
      const kind = await kindOf(resolved.absPath)
      if (kind) return { ok: true, absPath: resolved.absPath, kind }
    }
  }

  // Only a relative name is searched for: a full path that is not there names nothing else, and
  // `../Записка.docx` names a certain folder, so a file of that name elsewhere is another one.
  const elsewhere = (name: string): boolean =>
    /^(?:[a-z][a-z0-9+.-]*:|[\\/~]|\.\.(?:[\\/]|$))/i.test(name) ||
    /^\.\.(?:\/|$)/.test(posix.normalize(name.replaceAll('\\', '/')))
  if (projectRoot && !names.some(elsewhere)) {
    for (const name of names) {
      const path = await findByTail(projectRoot, name)
      if (path) return { ok: true, absPath: path, kind: 'file' }
    }
  }
  return { ok: true, absPath: first.absPath, kind: 'missing' }
}
