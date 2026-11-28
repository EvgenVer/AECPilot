// The board's rules without React (task T101, UR59): which card stands in which column,
// and the column edits — add, rename, colour, order, hide, «counts as done».

import type { Board, BoardColumn, ProjectTask } from '../../../../../shared/workbench'

export interface ColumnView {
  column: BoardColumn
  tasks: ProjectTask[]
}

const PRIORITY_RANK: Record<string, number> = { critical: 0, high: 1, medium: 2, low: 3 }

/** Cards in a column: the nearest due date first, then priority, then title. */
function byUrgency(a: ProjectTask, b: ProjectTask): number {
  const due = (a.due || '9999').localeCompare(b.due || '9999')
  if (due !== 0) return due
  const rank = (PRIORITY_RANK[a.priority] ?? 9) - (PRIORITY_RANK[b.priority] ?? 9)
  return rank !== 0 ? rank : a.title.localeCompare(b.title)
}

/** The visible columns with their cards. A card whose status names no visible column
 *  (a column was hidden or removed, or a file says something else) stands in the first
 *  column, so no task ever drops out of sight. */
export function layoutBoard(board: Board, tasks: readonly ProjectTask[]): ColumnView[] {
  const visible = board.columns.filter((column) => !column.hidden)
  if (visible.length === 0) return []
  const views = visible.map((column) => ({ column, tasks: [] as ProjectTask[] }))
  const byId = new Map(views.map((view) => [view.column.id, view]))
  for (const task of tasks) {
    if (task.archived) continue
    ;(byId.get(task.status) ?? views[0]).tasks.push(task)
  }
  for (const view of views) view.tasks.sort(byUrgency)
  return views
}

/** A column id from its name: lower-case latin/cyrillic letters and digits, unique. */
export function columnId(name: string, taken: readonly string[]): string {
  const base =
    name
      .toLowerCase()
      .replace(/[^\p{L}\p{N}]+/gu, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 40) || 'column'
  let id = base
  for (let n = 2; taken.includes(id); n++) id = `${base}-${n}`
  return id
}

export function addColumn(board: Board, name: string): Board {
  const label = name.trim()
  if (!label) return board
  const id = columnId(
    label,
    board.columns.map((column) => column.id)
  )
  return {
    columns: [
      ...board.columns,
      { id, label, color: '#8a94a0', icon: '', complete: false, hidden: false }
    ]
  }
}

export function updateColumn(board: Board, id: string, patch: Partial<BoardColumn>): Board {
  const rest = { ...patch }
  delete rest.id
  return {
    columns: board.columns.map((column) =>
      column.id === id
        ? { ...column, ...rest, label: (rest.label ?? column.label).trim() || column.label }
        : column
    )
  }
}

/** Moves a column one place left (-1) or right (+1) among all columns. */
export function moveColumn(board: Board, id: string, step: -1 | 1): Board {
  const columns = [...board.columns]
  const from = columns.findIndex((column) => column.id === id)
  const to = from + step
  if (from < 0 || to < 0 || to >= columns.length) return board
  ;[columns[from], columns[to]] = [columns[to], columns[from]]
  return { columns }
}

/** Two letters for an avatar chip. */
export function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean)
  const letters = parts.length > 1 ? parts[0][0] + parts[1][0] : (parts[0] ?? '?').slice(0, 2)
  return letters.toUpperCase()
}
