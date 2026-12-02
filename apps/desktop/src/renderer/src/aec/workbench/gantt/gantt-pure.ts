// The Gantt chart's geometry (task T102, UR59): which days the axis shows, the row of
// each task and where its bar lies. The layout follows dotpm's Gantt (rows by start
// date, a bar from start to due inclusive, a milestone as a diamond on its date,
// dependency arrows from the end of one bar to the start of the next); the drawing is
// ours, on the app's components.

import type { PlanDraft, ProjectTask } from '../../../../../shared/workbench'

const DAY_MS = 86_400_000

function utc(date: string): number {
  return Date.parse(`${date}T00:00:00Z`)
}

export function addDays(date: string, n: number): string {
  return new Date(utc(date) + n * DAY_MS).toISOString().slice(0, 10)
}

export function daysBetween(a: string, b: string): number {
  return Math.round((utc(b) - utc(a)) / DAY_MS)
}

export function isWeekend(date: string): boolean {
  const day = new Date(utc(date)).getUTCDay()
  return day === 0 || day === 6
}

export interface GanttRow {
  task: ProjectTask
  /** The dates drawn: the draft's when a draft is shown, else the task's. */
  start: string
  due: string
  /** The person the draft gives the task to (draft only). */
  draftPerson?: string | null
  /** The task's own dates, when the draft moves it. */
  was?: { start: string; due: string }
  milestone: boolean
}

/** Rows in the order dotpm draws them: dated tasks by start, then the undated ones. */
export function ganttRows(tasks: readonly ProjectTask[], draft: PlanDraft | null): GanttRow[] {
  const planned = new Map((draft?.items ?? []).map((item) => [item.taskId, item]))
  const rows = tasks.map((task): GanttRow => {
    const item = planned.get(task.id)
    const milestone = task.type === 'milestone' || (!task.start && !!task.due)
    if (item) {
      const moved = item.start !== task.start || item.due !== task.due
      return {
        task,
        start: item.start,
        due: item.due,
        draftPerson: item.personId,
        ...(moved ? { was: { start: task.start, due: task.due } } : {}),
        milestone: task.type === 'milestone'
      }
    }
    const start = task.start || task.due
    const due = task.due || task.start
    return { task, start, due, milestone }
  })
  const key = (row: GanttRow): string => row.start || '9999-99-99'
  return rows.sort(
    (a, b) => key(a).localeCompare(key(b)) || a.task.title.localeCompare(b.task.title)
  )
}

/** The days the axis shows: every bar with a margin, today, and at least `minDays`. */
function isDay(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false
  const time = Date.parse(`${value}T00:00:00Z`)
  return !Number.isNaN(time) && new Date(time).toISOString().slice(0, 10) === value
}

export function ganttRange(
  rows: readonly GanttRow[],
  today: string,
  minDays = 42
): { from: string; days: number } {
  const dates = rows.flatMap((row) => [
    row.start,
    row.due,
    row.was?.start ?? '',
    row.was?.due ?? ''
  ])
  // Full review 2026-12-02 (H5): a date written by hand or by an older build may not be a
  // day at all; it is left off the axis instead of breaking the whole chart.
  const known = [...dates.filter(isDay), today].sort()
  const from = addDays(known[0], -3)
  const to = addDays(known[known.length - 1], 7)
  return { from, days: Math.max(minDays, daysBetween(from, to) + 1) }
}

/** Arrows from each predecessor's bar to the task waiting on it: row indexes. */
export function dependencyLinks(rows: readonly GanttRow[]): { from: number; to: number }[] {
  const index = new Map(rows.map((row, i) => [row.task.id, i]))
  const links: { from: number; to: number }[] = []
  rows.forEach((row, to) => {
    for (const dep of row.task.dependencies) {
      const from = index.get(dep)
      if (from !== undefined && rows[from].due && row.start) links.push({ from, to })
    }
  })
  return links
}

/** The months over the axis: label and the span of days each covers. */
export function monthSpans(
  from: string,
  days: number,
  locale: string
): { label: string; start: number; length: number }[] {
  const spans: { label: string; start: number; length: number }[] = []
  for (let i = 0; i < days; i += 1) {
    const date = addDays(from, i)
    const month = date.slice(0, 7)
    const last = spans[spans.length - 1]
    if (last && last.label.startsWith(month)) {
      last.length += 1
      continue
    }
    const name = new Date(utc(date)).toLocaleDateString(locale, {
      month: 'long',
      year: 'numeric',
      timeZone: 'UTC'
    })
    spans.push({ label: `${month}|${name}`, start: i, length: 1 })
  }
  return spans.map((span) => ({ ...span, label: span.label.split('|')[1] }))
}
