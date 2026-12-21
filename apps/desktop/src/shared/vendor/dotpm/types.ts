/**
 * Copied from dotpm (obsidian-pm). See README.md in this folder.
 * Source:  packages/core/src/types.ts
 * Commit:  51e574f64af8f4cb4ef273e520555f264ad9eddf
 * License: MIT — Copyright (c) 2026 Stepan Kropachev and dotpm contributors (LICENSE)
 * Edits:
 *   - only the task part is kept: Task and its field types, StatusConfig, PriorityConfig,
 *     DEFAULT_STATUSES, DEFAULT_PRIORITIES, makeId, makeTask; projects, views, filters,
 *     settings and the local API are dropped (decision 0025: one project per vault, our
 *     own views);
 *   - `Task.filePath` is the path inside the vault's `tasks/` folder;
 *   - `makeTask` takes its default title as an argument instead of `t('task.newTitle')` —
 *     no i18n dependency here;
 *   - a new task has no start date (theirs starts today): a date nobody set looked like a
 *     planned one on the Gantt chart (task T140).
 */

export type TaskStatus = string
export type TaskPriority = string
export type TaskType = 'task' | 'milestone' | 'subtask'

export interface Recurrence {
  interval: 'daily' | 'weekly' | 'monthly' | 'yearly'
  every: number // e.g. every 2 weeks
  endDate?: string // YYYY-MM-DD
}

export interface TimeLog {
  date: string // YYYY-MM-DD
  hours: number
  note: string
}

export interface Task {
  id: string
  title: string
  description: string
  type: TaskType // a milestone has zero duration
  status: TaskStatus
  priority: TaskPriority
  start: string // YYYY-MM-DD, empty string = unset
  due: string // YYYY-MM-DD, empty string = unset
  progress: number // 0-100
  completed: string // YYYY-MM-DD, empty string = not completed; stamped when status becomes complete
  assignees: string[]
  tags: string[]
  subtasks: Task[]
  dependencies: string[] // task IDs
  recurrence?: Recurrence
  timeEstimate?: number // hours
  timeLogs?: TimeLog[]
  customFields: Record<string, unknown>
  createdAt: string
  updatedAt: string
  filePath?: string // vault path to this task's .md file
  archived?: boolean // runtime only, derived from file location in Archive/ subfolder
}

export interface StatusConfig {
  id: string
  label: string
  color: string
  icon: string
  complete: boolean
}

export interface PriorityConfig {
  id: TaskPriority
  label: string
  color: string
  icon: string
}

export const DEFAULT_STATUSES: StatusConfig[] = [
  { id: 'todo', label: 'To Do', color: '#8a94a0', icon: '', complete: false },
  { id: 'in-progress', label: 'In Progress', color: '#8b72be', icon: '', complete: false },
  { id: 'blocked', label: 'Blocked', color: '#c47070', icon: '', complete: false },
  { id: 'review', label: 'In Review', color: '#b8a06b', icon: '', complete: false },
  { id: 'done', label: 'Done', color: '#79b58d', icon: '', complete: true },
  { id: 'cancelled', label: 'Cancelled', color: '#767491', icon: '', complete: true }
]

export const DEFAULT_PRIORITIES: PriorityConfig[] = [
  { id: 'critical', label: 'Critical', color: '#c47070', icon: '' },
  { id: 'high', label: 'High', color: '#b8a06b', icon: '' },
  { id: 'medium', label: 'Medium', color: '#8a94a0', icon: '' },
  { id: 'low', label: 'Low', color: '#79b58d', icon: '' }
]

export function makeId(): string {
  return Math.random().toString(36).slice(2, 10) + Date.now().toString(36)
}

export function makeTask(
  overrides: Partial<Task> = {},
  defaults: { title: string } = { title: 'New task' }
): Task {
  const now = new Date().toISOString()
  return {
    id: makeId(),
    title: defaults.title,
    description: '',
    type: 'task',
    status: 'todo',
    priority: 'medium',
    start: '',
    due: '',
    progress: 0,
    completed: '',
    assignees: [],
    tags: [],
    subtasks: [],
    dependencies: [],
    customFields: {},
    createdAt: now,
    updatedAt: now,
    ...overrides
  }
}
