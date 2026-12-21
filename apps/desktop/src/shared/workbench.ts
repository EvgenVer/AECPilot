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
  /** UR61: the comment's point is settled. Written as ` ✓` after the time. */
  resolved?: boolean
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
  /** Days the person does not work on the project (holiday, leave), inclusive; the
   *  planner of T102 skips them. Absent — none. */
  away?: { from: string; to: string }[]
}

export interface BoardColumn extends StatusConfig {
  hidden: boolean
}

export interface Board {
  columns: BoardColumn[]
}

export type WorkbenchChange =
  { kind: 'tasks'; ids: string[] } | { kind: 'people' } | { kind: 'board' } | { kind: 'plan' }

/** Fields a change may not touch: the identity of the task and its file. */
export type TaskPatch = Partial<
  Omit<ProjectTask, 'id' | 'filePath' | 'createdAt' | 'updatedAt' | 'comments'>
>

export interface WorkbenchSnapshot {
  tasks: ProjectTask[]
  people: Person[]
  board: Board
  /** Task T102: the plan draft on the Gantt chart, until applied or rejected. */
  plan: PlanDraft | null
}

/** Task T102 (UR59): one task of a plan draft — who does it and when. */
export interface PlanDraftItem {
  taskId: string
  /** Null for a milestone, and for every task of a plan counted without people (T141). */
  personId: string | null
  start: string
  due: string
}

/** Task T102 (UR59): the plan the planner counted, shown on the Gantt chart as a draft. */
export interface PlanDraft {
  id: string
  createdAt: string
  by: 'agent' | 'person'
  /** The agent's request that asked for it. */
  request?: string
  items: PlanDraftItem[]
  unplaced: { taskId: string; reason: 'cycle' | 'blocked' | 'no-person' | 'no-dates' }[]
  finish: string
  /** Task T141: the tasks without effort, each counted as one working day. */
  assumed?: string[]
  /** Task T141: counted without people — dates only, `parallel` tasks at a time. */
  parallel?: number
  /** Task id → its `updatedAt` when the plan was counted. */
  base: Record<string, string>
}

export type WorkbenchReply<T> = { ok: true; value: T } | { ok: false; error: string }

/** Task T100: a window of the project's tasks — the board, the Gantt chart or a canvas. */
export interface WorkbenchWindowRequest {
  view: 'board' | 'gantt' | 'canvas'
  /** The canvas name (`canvases/<name>.excalidraw`). */
  id?: string
  /** Task T105: an object of the canvas to show and select. */
  element?: string
}

/** The main window's painted theme: `<html>`'s classes, inline style and data attributes. */
export interface WorkbenchTheme {
  className: string
  style: string
  dataset: Record<string, string>
}

/** Task T104 (UR60): a canvas of the project, `canvases/<name>.excalidraw`. */
export interface CanvasInfo {
  name: string
  updatedAt: string
}

/** What a canvas file keeps: Excalidraw's elements and a few view settings. Elements
 *  are Excalidraw's own objects; the main process does not interpret them. */
export interface CanvasScene {
  elements: (Record<string, unknown> & { id?: unknown; isDeleted?: unknown })[]
  appState: { viewBackgroundColor?: string; gridSize?: number | null }
}

/** An image of a canvas, as Excalidraw holds it; on disk `<name>.files/<id>.<ext>`. */
export interface CanvasFile {
  id: string
  mimeType: string
  dataURL: string
}

/** Where an image cut from a document came from: `customData.aecSource` of the element. */
export interface CanvasSourceLink {
  source: string
  path: string
  page: number
  size: number
  mtimeMs: number
}

/** Task T105 (UR61): where a task is on the canvases — its live card, or an object
 *  bound to it. */
export interface CanvasLink {
  canvas: string
  element: string
  kind: 'card' | 'bound'
}

/** Task T105 (UR61): a comment on a canvas object, kept in its `customData.aecComments`. */
export interface CanvasComment {
  author: string
  at: string
  text: string
  resolved?: boolean
}

/** Without people, how many tasks a plan may run at the same time (T141). */
export const MAX_PARALLEL = 20

/** Working days a task takes, for the planner and for a task put on the chart by hand: by
 *  its effort, at least one, one without effort; a milestone takes none. */
export function workingDays(type: string, hours: number | undefined, hoursPerDay = 8): number {
  if (type === 'milestone') return 0
  if (hours === undefined || !Number.isFinite(hours) || hours <= 0) return 1
  return Math.max(1, Math.ceil(hours / hoursPerDay - 1e-9))
}
