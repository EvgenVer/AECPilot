// The plan of a project's tasks across its people (task T102, UR59, decision 0025:
// «the agent thinks, the program counts»).
//
// A serial schedule generation scheme: tasks are taken one at a time in the order of
// their dependencies and, among the tasks that are ready, by priority and due date;
// each goes to the person of a fitting role who can finish it earliest, on the first
// run of that person's free working days long enough for it. A person never has two
// tasks on one day, a task never starts before the day after its predecessors end, and
// weekends, holidays and a person's days away are not worked.
//
// The agent decides who fits what (roles, pins, priorities) and passes it in; this
// function only does the arithmetic. Input and output are plain data, so the function
// can be swapped for an optimising solver (OR-Tools, SolverForge) without touching the
// Gantt chart or the agent's tool. Ceiling: the plan is not optimal and can be 10–20 %
// longer than the best one.

import { workingDays } from '../../shared/workbench'

export interface PlanAway {
  from: string
  to: string
}

export interface PlanPerson {
  id: string
  roles: readonly string[]
  away?: readonly PlanAway[]
}

export interface PlanTask {
  id: string
  type: 'task' | 'milestone' | 'subtask'
  priority: string
  /** Hours of work; absent counts as one working day. */
  effortHours?: number
  dependencies: readonly string[]
  /** The role the task needs; absent — anyone. */
  role?: string
  /** The person the task is pinned to; absent — the planner picks. */
  pinned?: string
}

/** A task outside the plan that a planned task waits on: only its end date counts. */
export interface PlanFixed {
  id: string
  due: string
  done: boolean
}

export interface PlanInput {
  tasks: readonly PlanTask[]
  fixed?: readonly PlanFixed[]
  people: readonly PlanPerson[]
  /** Days people already spend on tasks outside the plan (T141): not planned over. */
  busy?: readonly { personId: string; from: string; to: string }[]
  /** The first day work may start, `YYYY-MM-DD`. */
  start: string
  hoursPerDay?: number
  /** Days off for everyone, `YYYY-MM-DD`. */
  holidays?: readonly string[]
}

export interface PlanAssignment {
  taskId: string
  /** Null for a milestone: it is a date, not work. */
  personId: string | null
  start: string
  due: string
  days: number
}

export type UnplacedReason = 'cycle' | 'blocked' | 'no-person' | 'no-dates'

export interface PlanResult {
  assignments: PlanAssignment[]
  unplaced: { taskId: string; reason: UnplacedReason }[]
  /** The last day of the plan, or '' when nothing was placed. */
  finish: string
}

const DAY_MS = 86_400_000
/** The search stops this far past the start: a plan that does not fit is reported. */
const HORIZON_DAYS = 5 * 366
const PRIORITY_RANK: Record<string, number> = { critical: 0, high: 1, medium: 2, low: 3 }

function utc(date: string): number {
  return Date.parse(`${date}T00:00:00Z`)
}

function addDays(date: string, n: number): string {
  return new Date(utc(date) + n * DAY_MS).toISOString().slice(0, 10)
}

function isWeekend(date: string): boolean {
  const day = new Date(utc(date)).getUTCDay()
  return day === 0 || day === 6
}

/** What moving a task to `next` writes, or null when the dates cannot be taken. A date written
 *  into the file by hand that is no day is left as it stands while the person changes the other;
 *  `readable` is false then, and no dependent task can be counted from it. */
export function movePatch(
  now: { start: string; due: string },
  next: { start: string; due: string }
): { patch: { start?: string; due?: string }; readable: boolean } | null {
  const patch: { start?: string; due?: string } = {}
  let readable = true
  for (const key of ['start', 'due'] as const) {
    if (!next[key] || isPlanDate(next[key])) patch[key] = next[key]
    else if (next[key] === now[key]) readable = false
    else return null
  }
  if (patch.start && patch.due && patch.due < patch.start) return null
  return { patch, readable }
}

export function isPlanDate(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    /^\d{4}-\d{2}-\d{2}$/.test(value) &&
    !Number.isNaN(utc(value)) &&
    new Date(utc(value)).toISOString().slice(0, 10) === value
  )
}

/** Working days a task takes: at least one, none for a milestone. */
export function taskDays(task: PlanTask, hoursPerDay = 8): number {
  return workingDays(task.type, task.effortHours, hoursPerDay)
}

/** Tasks in the order the planner takes them, and those caught in a dependency cycle. */
export function planOrder(tasks: readonly PlanTask[]): { order: PlanTask[]; cycle: string[] } {
  const byId = new Map(tasks.map((task) => [task.id, task]))
  const index = new Map(tasks.map((task, i) => [task.id, i]))
  const waiting = new Map<string, number>()
  const dependents = new Map<string, string[]>()
  for (const task of tasks) {
    const deps = [...new Set(task.dependencies)].filter((id) => byId.has(id) && id !== task.id)
    waiting.set(task.id, deps.length)
    for (const dep of deps) dependents.set(dep, [...(dependents.get(dep) ?? []), task.id])
  }
  const rank = (task: PlanTask): [number, number] => [
    PRIORITY_RANK[task.priority] ?? 2,
    index.get(task.id) ?? 0
  ]
  const ready = tasks.filter((task) => waiting.get(task.id) === 0)
  const order: PlanTask[] = []
  while (ready.length > 0) {
    ready.sort((a, b) => {
      const [pa, ia] = rank(a)
      const [pb, ib] = rank(b)
      return pa - pb || ia - ib
    })
    const next = ready.shift()!
    order.push(next)
    for (const id of dependents.get(next.id) ?? []) {
      const left = (waiting.get(id) ?? 0) - 1
      waiting.set(id, left)
      if (left === 0) ready.push(byId.get(id)!)
    }
  }
  const placed = new Set(order.map((task) => task.id))
  return { order, cycle: tasks.filter((task) => !placed.has(task.id)).map((task) => task.id) }
}

export function planSchedule(input: PlanInput): PlanResult {
  const hoursPerDay = input.hoursPerDay && input.hoursPerDay > 0 ? input.hoursPerDay : 8
  const holidays = new Set(input.holidays ?? [])
  const fixed = new Map((input.fixed ?? []).map((task) => [task.id, task]))
  const people = input.people
  const busy = new Map(people.map((person) => [person.id, new Set<string>()]))
  const load = new Map(people.map((person) => [person.id, 0]))
  const away = new Map(
    people.map((person) => [
      person.id,
      (person.away ?? []).filter((range) => isPlanDate(range.from) && isPlanDate(range.to))
    ])
  )
  const offFor = (personId: string | null, date: string): boolean =>
    isWeekend(date) ||
    holidays.has(date) ||
    (personId !== null &&
      (away.get(personId) ?? []).some((range) => range.from <= date && date <= range.to))
  const lastDay = addDays(input.start, HORIZON_DAYS)
  for (const one of input.busy ?? []) {
    const days = busy.get(one.personId)
    if (!days || !isPlanDate(one.from) || !isPlanDate(one.to)) continue
    let date = one.from > input.start ? one.from : input.start
    for (; date <= one.to && date <= lastDay; date = addDays(date, 1)) days.add(date)
  }

  const { order, cycle } = planOrder(input.tasks)
  const assignments: PlanAssignment[] = []
  const unplaced: PlanResult['unplaced'] = cycle.map((taskId) => ({ taskId, reason: 'cycle' }))
  const endOf = new Map<string, string>()
  const failed = new Set(cycle)

  for (const task of order) {
    // The day after the latest predecessor ends; a predecessor that could not be placed
    // blocks the task, one that is already done does not hold it back.
    let earliest = input.start
    let blocked = false
    for (const dep of task.dependencies) {
      if (dep === task.id) continue
      if (failed.has(dep)) {
        blocked = true
        break
      }
      const end = endOf.get(dep) ?? (fixed.get(dep)?.done ? '' : (fixed.get(dep)?.due ?? ''))
      if (end && addDays(end, 1) > earliest) earliest = addDays(end, 1)
    }
    if (blocked) {
      failed.add(task.id)
      unplaced.push({ taskId: task.id, reason: 'blocked' })
      continue
    }

    const days = taskDays(task, hoursPerDay)
    if (days === 0) {
      let date = earliest
      while (offFor(null, date) && date < lastDay) date = addDays(date, 1)
      assignments.push({ taskId: task.id, personId: null, start: date, due: date, days: 0 })
      endOf.set(task.id, date)
      continue
    }

    const role = task.role?.trim().toLowerCase()
    const candidates = task.pinned
      ? people.filter((person) => person.id === task.pinned)
      : people.filter(
          (person) => !role || person.roles.some((one) => one.trim().toLowerCase() === role)
        )
    if (candidates.length === 0) {
      failed.add(task.id)
      unplaced.push({ taskId: task.id, reason: 'no-person' })
      continue
    }

    let best: { person: string; dates: string[] } | null = null
    for (const person of candidates) {
      const dates = firstRun(person.id, earliest, days, busy.get(person.id)!, offFor, lastDay)
      if (!dates) continue
      if (
        !best ||
        dates[dates.length - 1] < best.dates[best.dates.length - 1] ||
        (dates[dates.length - 1] === best.dates[best.dates.length - 1] &&
          (dates[0] < best.dates[0] ||
            (dates[0] === best.dates[0] && load.get(person.id)! < load.get(best.person)!)))
      ) {
        best = { person: person.id, dates }
      }
    }
    if (!best) {
      failed.add(task.id)
      unplaced.push({ taskId: task.id, reason: 'no-dates' })
      continue
    }
    for (const date of best.dates) busy.get(best.person)!.add(date)
    load.set(best.person, load.get(best.person)! + days)
    const start = best.dates[0]
    const due = best.dates[best.dates.length - 1]
    assignments.push({ taskId: task.id, personId: best.person, start, due, days })
    endOf.set(task.id, due)
  }

  const finish = assignments.reduce((last, one) => (one.due > last ? one.due : last), '')
  return { assignments, unplaced, finish }
}

/** The person's first `days` working days in a row, from `from` on, none of them taken.
 *  Days off between them are skipped, a taken day starts the run over. */
function firstRun(
  personId: string,
  from: string,
  days: number,
  taken: ReadonlySet<string>,
  offFor: (personId: string | null, date: string) => boolean,
  lastDay: string
): string[] | null {
  let run: string[] = []
  for (let date = from; date <= lastDay; date = addDays(date, 1)) {
    if (offFor(personId, date)) continue
    if (taken.has(date)) {
      run = []
      continue
    }
    run.push(date)
    if (run.length === days) return run
  }
  return null
}
