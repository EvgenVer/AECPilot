// The Gantt chart's geometry (task T102, UR59): which days the axis shows, the row of
// each task and where its bar lies. The layout follows dotpm's Gantt (rows by start
// date, a bar from start to due inclusive, a milestone as a diamond on its date,
// dependency arrows from the end of one bar to the start of the next); the drawing is
// ours, on the app's components.

import type { PlanDraft, ProjectTask } from '../../../../../shared/workbench'
import { workingDays } from '../../../../../shared/workbench'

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

/** Pixels a day takes on the chart at the steps the header offers; between them the wheel
 *  goes smoothly (T161). */
export const DAY_STEPS = { day: 28, week: 12, month: 4 } as const
export type GanttStep = keyof typeof DAY_STEPS
export const clampDay = (day: number): number => Math.min(90, Math.max(2, day))
/** The step the header marks for a day this wide. */
export const stepOf = (day: number): GanttStep => (day >= 18 ? 'day' : day >= 7 ? 'week' : 'month')

/** How large the whole window is drawn: whole percents. */
export const clampWindow = (scale: number): number =>
  Math.round(Math.min(1.5, Math.max(0.5, scale)) * 100) / 100

/** One notch of a wheel changes a scale by about a sixth, a touchpad by as little as it moves. */
export function wheelFactor(delta: number, mode = 0): number {
  const pixels = mode === 1 ? delta * 33 : mode === 2 ? delta * 100 : delta
  return Math.exp(-Math.max(-300, Math.min(300, pixels)) * 0.0015)
}

/** Where to scroll the timeline so that the day under the pointer stays there. `at` is the
 *  pointer's distance from the timeline's visible left side. */
export function scrollKeeping(
  scrollLeft: number,
  at: number,
  before: number,
  after: number
): number {
  return ((scrollLeft + at) / before) * after - at
}

/** How a pointer changes a task's dates (T140): a bar moved or stretched at an edge, a bar
 *  drawn on an empty row, a name carried from the list onto a day. */
export type DragKind = 'move' | 'start' | 'end' | 'place' | 'drop'

/** Working days a task given its first date takes: by its effort, one without it — the
 *  planner's rule (`plan-pure.ts`). */
export function defaultSpan(task: Pick<ProjectTask, 'timeEstimate' | 'type'>): number {
  return Math.max(1, workingDays(task.type, task.timeEstimate))
}

/** The last of `days` working days from `start`; `start` counts even on a weekend. */
export function lastDay(start: string, days: number): string {
  let date = start
  for (let left = days - 1; left > 0;) {
    date = addDays(date, 1)
    if (!isWeekend(date)) left -= 1
  }
  return date
}

/** The dates of a task dragged from the day `grabbed` to the day `at`. `dates` are its
 *  dates now, null or empty when it has none; `span` is what it takes by default. */
export function dragDates(
  kind: DragKind,
  dates: { start: string; due: string } | null,
  grabbed: string,
  at: string,
  span: number
): { start: string; due: string } {
  const shift = daysBetween(grabbed, at)
  if (dates?.start && kind !== 'place') {
    const { start, due } = dates
    if (kind === 'drop') return { start: at, due: addDays(at, daysBetween(start, due)) }
    if (kind === 'move') return { start: addDays(start, shift), due: addDays(due, shift) }
    if (kind === 'start') {
      const next = addDays(start, shift)
      return { start: next > due ? due : next, due }
    }
    const next = addDays(due, shift)
    return { start, due: next < start ? start : next }
  }
  if (kind === 'place' && shift !== 0) {
    return shift > 0 ? { start: grabbed, due: at } : { start: at, due: grabbed }
  }
  return { start: at, due: lastDay(at, span) }
}

/** `rows` in the order the person sees now; tasks it does not know yet go last, oldest
 *  first, so a task does not move when it gets its dates. */
export function keepOrder(rows: readonly GanttRow[], ids: readonly string[]): GanttRow[] {
  const place = new Map(ids.map((id, i) => [id, i]))
  const at = (row: GanttRow): number => place.get(row.task.id) ?? ids.length
  return [...rows].sort((a, b) => at(a) - at(b) || a.task.createdAt.localeCompare(b.task.createdAt))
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
    // Only a milestone is a diamond: a task with a due date alone is a bar of one day, so
    // that it can be stretched (T140).
    const milestone = task.type === 'milestone'
    if (item) {
      const moved = item.start !== task.start || item.due !== task.due
      return {
        task,
        start: item.start,
        due: item.due,
        draftPerson: item.personId,
        ...(moved ? { was: { start: task.start, due: task.due } } : {}),
        milestone
      }
    }
    // A date written by hand that is no day counts as none; the card shows it as it is.
    const from = isDay(task.start) ? task.start : ''
    const to = isDay(task.due) ? task.due : ''
    const start = from || to
    const due = to < start ? start : to
    return { task, start, due, milestone }
  })
  const key = (row: GanttRow): string => row.start || '9999-99-99'
  return rows.sort(
    (a, b) => key(a).localeCompare(key(b)) || a.task.title.localeCompare(b.task.title)
  )
}

export function isDay(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false
  const time = Date.parse(`${value}T00:00:00Z`)
  return !Number.isNaN(time) && new Date(time).toISOString().slice(0, 10) === value
}

/** The days the axis shows: every bar with a margin, today, and at least `minDays`. */
export function ganttRange(
  rows: readonly GanttRow[],
  today: string,
  minDays = 42,
  margin: { before: number; after: number } = { before: 3, after: 7 }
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
  const from = addDays(known[0], -margin.before)
  const to = addDays(known[known.length - 1], margin.after)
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
  locale: string,
  short = false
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
      month: short ? 'short' : 'long',
      year: short ? '2-digit' : 'numeric',
      timeZone: 'UTC'
    })
    spans.push({ label: `${month}|${name}`, start: i, length: 1 })
  }
  return spans.map((span) => ({ ...span, label: span.label.split('|')[1] }))
}
