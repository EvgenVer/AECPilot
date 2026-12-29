// The table to the left of the timeline (task T160, UR88): which columns it shows, their
// order and widths, and what a date or a duration typed into a cell means for the task.

import { addDays, daysBetween, isDay, lastDay } from './gantt-pure'

export const COLUMN_IDS = [
  'title',
  'assignee',
  'start',
  'due',
  'duration',
  'status',
  'priority',
  'progress',
  'effort',
  'type',
  'tags'
] as const
export type ColumnId = (typeof COLUMN_IDS)[number]

export interface TableLayout {
  /** Every column in the person's order; the name always comes first. */
  order: ColumnId[]
  shown: ColumnId[]
  widths: Record<ColumnId, number>
}

export const DEFAULT_LAYOUT: TableLayout = {
  order: [...COLUMN_IDS],
  shown: ['title', 'assignee', 'start', 'due'],
  widths: {
    title: 300,
    assignee: 130,
    start: 138,
    due: 138,
    duration: 84,
    status: 130,
    priority: 120,
    progress: 92,
    effort: 92,
    type: 112,
    tags: 140
  }
}

const MAX = 1200
export const clampWidth = (id: ColumnId, width: number): number =>
  Math.round(Math.min(MAX, Math.max(id === 'title' ? 140 : 64, width)))

/** What the window kept, repaired: a column added by a newer version goes last, hidden. */
export function parseLayout(raw: string | null): TableLayout {
  let kept: Partial<Record<keyof TableLayout, unknown>> = {}
  try {
    const value: unknown = JSON.parse(raw ?? '')
    if (value && typeof value === 'object') kept = value
  } catch {
    // nothing kept
  }
  const known = (value: unknown): ColumnId[] | null =>
    Array.isArray(value)
      ? COLUMN_IDS.filter((id) => value.includes(id)).sort(
          (a, b) => value.indexOf(a) - value.indexOf(b)
        )
      : null
  const order = known(kept.order) ?? DEFAULT_LAYOUT.order
  const shown = known(kept.shown) ?? DEFAULT_LAYOUT.shown
  const widths = (kept.widths ?? {}) as Record<string, unknown>
  return {
    order: ['title', ...[...new Set([...order, ...COLUMN_IDS])].filter((id) => id !== 'title')],
    shown: [...new Set<ColumnId>(['title', ...shown])],
    widths: Object.fromEntries(
      COLUMN_IDS.map((id) => [
        id,
        typeof widths[id] === 'number' && Number.isFinite(widths[id])
          ? clampWidth(id, widths[id])
          : DEFAULT_LAYOUT.widths[id]
      ])
    ) as Record<ColumnId, number>
  }
}

export interface PlacedColumn {
  id: ColumnId
  left: number
  width: number
}

export function placeColumns(layout: TableLayout): PlacedColumn[] {
  let left = 0
  return layout.order
    .filter((id) => layout.shown.includes(id))
    .map((id) => {
      const width = layout.widths[id]
      left += width
      return { id, left: left - width, width }
    })
}

/** The layout while the head of `id` is carried to `x`: it changes places with a neighbour
 *  once the pointer is past the neighbour's middle. */
export function carryColumn(layout: TableLayout, id: ColumnId, x: number): TableLayout {
  if (id === 'title') return layout
  const placed = placeColumns(layout)
  const at = placed.findIndex((column) => column.id === id)
  const before = placed[at - 1]
  const after = placed[at + 1]
  const other =
    after && x > after.left + after.width / 2
      ? after.id
      : before && before.id !== 'title' && x < before.left + before.width / 2
        ? before.id
        : null
  if (!other) return layout
  const order = layout.order.filter((one) => one !== id)
  order.splice(order.indexOf(other) + (other === after?.id ? 1 : 0), 0, id)
  return { ...layout, order }
}

/** The dates of a task after `value` is typed as its start or due. A start past the due, or
 *  a due before the start, moves the whole task and keeps its length. */
export function editedDates(
  now: { start: string; due: string },
  field: 'start' | 'due',
  value: string,
  span: number
): { start: string; due: string } {
  // A date written into the file by hand that is no day is kept as it stands: nothing can be
  // counted from it, and the person did not touch it.
  const other = field === 'start' ? now.due : now.start
  if (other && !isDay(other)) return { ...now, [field]: value }
  const start = isDay(now.start) ? now.start : ''
  const due = isDay(now.due) ? now.due : ''
  if (!value) return { start, due, [field]: '' }
  if (field === 'start') {
    if (!start && !due) return { start: value, due: lastDay(value, span) }
    if (!due || value <= due) return { start: value, due }
    return { start: value, due: start ? addDays(value, daysBetween(start, due)) : value }
  }
  if (!start || value >= start) return { start, due: value }
  return { start: due ? addDays(value, -daysBetween(start, due)) : value, due: value }
}

/** The due date of a task that takes `days` calendar days from `start`, as its bar does. */
export function dueAfter(start: string, days: number): string {
  return addDays(start, Math.max(1, Math.round(days)) - 1)
}
