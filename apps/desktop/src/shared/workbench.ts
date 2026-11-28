// The project's tasks as both sides of the bridge see them (task T98, decision 0025).
// The main process owns the files (`main/workbench/`); windows get these shapes.

import type { StatusConfig, Task } from './vendor/dotpm/types'

/** A file a task points at: a project file (`source: "project"`) or a file of a
 *  connected source, by the source id. Attaching never copies or changes it. */
export interface TaskAttachment {
  source: string
  path: string
}

export interface TaskComment {
  author: string
  /** ISO time; with the author it identifies the comment. */
  at: string
  text: string
}

export interface ProjectTask extends Task {
  /** The parent task, or null for a top-level task. */
  parentId: string | null
  attachments: TaskAttachment[]
  comments: TaskComment[]
}

export interface Person {
  id: string
  name: string
  roles: string[]
  color: string
}

export interface BoardColumn extends StatusConfig {
  hidden: boolean
}

export interface Board {
  columns: BoardColumn[]
}

export type WorkbenchChange =
  { kind: 'tasks'; ids: string[] } | { kind: 'people' } | { kind: 'board' }

/** Fields a change may not touch: the identity of the task and its file. */
export type TaskPatch = Partial<
  Omit<ProjectTask, 'id' | 'filePath' | 'createdAt' | 'updatedAt' | 'comments'>
>

export interface WorkbenchSnapshot {
  tasks: ProjectTask[]
  people: Person[]
  board: Board
}

export type WorkbenchReply<T> = { ok: true; value: T } | { ok: false; error: string }
