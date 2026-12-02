// One task of the project as a file in `tasks/` (task T98, decision 0025, UR58).
//
// A task is a Markdown file a person can read and attach to a letter: dotpm's YAML
// frontmatter (`shared/vendor/dotpm`) with our two additions, the description as the
// body, and the comments below it as a section of their own.
//
//   ---
//   pm-task: true
//   id: "k3x9…"
//   title: "Расчёт узла У-5"
//   …dotpm fields…
//   aec-attachments:
//     - source: "project"
//       path: "КЖ/узел У-5.dwg"
//   ---
//
//   Описание задачи.
//
//   ## Комментарии
//
//   ### Иван — 2026-11-27T10:15:00.000Z
//
//   Текст комментария.
//
// Fields a person or another tool added to the frontmatter are kept as they are
// (dotpm's `foreignFrontmatter`). Only pure functions here: the service owns the disk.

import type { ProjectTask, TaskComment } from '../../shared/workbench'
import { makeTask } from '../../shared/vendor/dotpm/types'
import { parseFrontmatter, TASK_FRONTMATTER_KEY } from '../../shared/vendor/dotpm/yaml-parser'
import {
  foreignFrontmatter,
  hydrateTaskFromFile,
  serializeTask,
  TASK_FRONTMATTER_KEYS
} from '../../shared/vendor/dotpm/yaml-task'

export const ATTACHMENTS_KEY = 'aec-attachments'
const OWNED_KEYS: ReadonlySet<string> = new Set([...TASK_FRONTMATTER_KEYS, ATTACHMENTS_KEY])

/** The heading the comments are written under. Read in both interface languages,
 *  so a project opened with the other language keeps its comments. */
export const COMMENTS_HEADING = '## Комментарии'
const COMMENTS_HEADINGS = /^## (?:Комментарии|Comments)[ \t]*$/m
const COMMENT_HEAD = /^### (.+?) — (\d{4}-\d{2}-\d{2}T\S+)( ✓)?[ \t]*$/gm

export type { ProjectTask, TaskAttachment, TaskComment } from '../../shared/workbench'

export interface ParsedTaskFile {
  task: ProjectTask
  /** Frontmatter fields we do not own, written back unchanged. */
  foreign: Record<string, unknown>
}

function attachmentList(raw: unknown): ProjectTask['attachments'] {
  if (!Array.isArray(raw)) return []
  const out: ProjectTask['attachments'] = []
  for (const entry of raw) {
    if (!entry || typeof entry !== 'object') continue
    const { source, path } = entry as Record<string, unknown>
    if (typeof source === 'string' && source && typeof path === 'string' && path) {
      out.push({ source, path })
    }
  }
  return out
}

function splitComments(body: string): { description: string; comments: TaskComment[] } {
  const heading = COMMENTS_HEADINGS.exec(body)
  if (!heading) return { description: body.trim(), comments: [] }
  const description = body.slice(0, heading.index).trim()
  const rest = body.slice(heading.index + heading[0].length)
  const heads = [...rest.matchAll(COMMENT_HEAD)]
  const comments = heads.map((head, i) => {
    const start = head.index + head[0].length
    const end = i + 1 < heads.length ? heads[i + 1].index : rest.length
    const text = rest.slice(start, end).trim()
    return head[3]
      ? { author: head[1].trim(), at: head[2], text, resolved: true }
      : { author: head[1].trim(), at: head[2], text }
  })
  return { description, comments }
}

/** An id the service can build a file name from: the id becomes the start of the task's
 *  file name (`taskFileName`), so no path separator, drive or stream colon, Windows-
 *  forbidden character, control character or dot-only name (stage 5 security review: a
 *  planted `id: ../../x` made a path outside `tasks/`). */
export function isSafeTaskId(id: string): boolean {
  return (
    id.trim() !== '' &&
    id.length <= 128 &&
    // eslint-disable-next-line no-control-regex -- control characters are what it refuses
    !/[\\/:*?"<>|\x00-\x1f]/.test(id) &&
    !/^\.+$/.test(id.trim())
  )
}

/** A task file → the task, or null when the file is not a task we can read: no
 *  frontmatter, no `pm-task` mark, no usable id, or frontmatter that does not parse. A file
 *  we cannot read is left alone — never rewritten from a guess. */
export function parseTaskFile(
  content: string,
  filePath: string,
  untitled: string
): ParsedTaskFile | null {
  const parsed = parseFrontmatter(content)
  if (parsed.kind !== 'frontmatter') return null
  const { frontmatter, body } = parsed
  if (frontmatter[TASK_FRONTMATTER_KEY] !== true) return null
  if (typeof frontmatter.id !== 'string' || !isSafeTaskId(frontmatter.id)) return null

  const { description, comments } = splitComments(body)
  const { task, parentId } = hydrateTaskFromFile(frontmatter, description, filePath, untitled)
  return {
    task: {
      ...task,
      parentId,
      attachments: attachmentList(frontmatter[ATTACHMENTS_KEY]),
      comments
    },
    foreign: foreignFrontmatter(frontmatter, OWNED_KEYS)
  }
}

/** Lines of free text that would read back as our structure — the comments heading in
 *  a description, a comment's own head line inside a comment — get a backslash, which
 *  Markdown shows as the same text (review T107: a comment could forge another
 *  person's comment). Only these lines; a person's other headings stay as written. */
function escapeLines(text: string, pattern: RegExp): string {
  const head = new RegExp(pattern.source)
  return text
    .split('\n')
    .map((line) => (head.test(line) ? `\\${line}` : line))
    .join('\n')
}

/** The task → file content. `serializeTaskFile(parseTaskFile(x))` keeps every field. */
export function serializeTaskFile(
  task: ProjectTask,
  foreign: Record<string, unknown> = {}
): string {
  const { parentId, attachments, comments, ...dotpm } = task
  const extra: Record<string, unknown> = attachments.length
    ? { [ATTACHMENTS_KEY]: attachments.map(({ source, path }) => ({ source, path })) }
    : {}
  const description = escapeLines(dotpm.description ?? '', COMMENTS_HEADINGS)
  const head = serializeTask({ ...dotpm, description, subtasks: [] }, parentId, {
    ...extra,
    ...foreign
  })
  if (comments.length === 0) return head
  const lines = [head.trimEnd(), '', COMMENTS_HEADING]
  for (const comment of comments) {
    const mark = comment.resolved ? ' ✓' : ''
    lines.push('', `### ${comment.author.replace(/\s+/g, ' ').trim()} — ${comment.at}${mark}`, '')
    lines.push(escapeLines(comment.text.trim(), COMMENT_HEAD))
  }
  lines.push('')
  return lines.join('\n')
}

/** A new task with dotpm's defaults and ours. */
export function newProjectTask(
  overrides: Partial<ProjectTask>,
  defaults: { title: string; today: string }
): ProjectTask {
  const { parentId = null, attachments = [], comments = [], ...rest } = overrides
  return { ...makeTask(rest, defaults), parentId, attachments, comments }
}
