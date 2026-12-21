// The plan draft (task T102, UR59): what the planner is asked, and what «Применить»
// writes. Pure — the host runs the planner in a worker thread and keeps the draft.
//
// The agent (or the person) says which tasks, which people, who fits what; the tasks'
// own effort, priority and dependencies do the rest. The draft lies on the Gantt chart
// until the person applies or rejects it; the agent never applies it.

import type { PlanDraft, PlanDraftItem, ProjectTask } from '../../shared/workbench'
import { MAX_PARALLEL } from '../../shared/workbench'

import type { Board, Person } from './people-board'
import { isPlanDate, type PlanInput, type PlanResult } from './plan-pure'

export interface PlanRequest {
  /** The tasks to plan; absent — every task not in a «done» column. */
  taskIds?: readonly string[]
  /** The people to plan on; absent — everyone in people.yaml. Nobody (an empty list, or
   *  a project without people) — dates only, see `parallel`. */
  peopleIds?: readonly string[]
  /** Task T141: without people, how many tasks go at the same time; absent — one. */
  parallel?: number
  /** Task id → the role it needs; absent — the task's first label that is a role. */
  roles?: Readonly<Record<string, string>>
  /** Task id → the person it is pinned to; absent — whoever the task is assigned to. */
  pins?: Readonly<Record<string, string>>
  /** First day of work; absent — today. */
  start?: string
  holidays?: readonly string[]
}

export type PlanErrorCode = 'unknownTasks' | 'noTasks' | 'unknownPerson' | 'pinOutside' | 'badStart'

/** Task T141: the planner needs someone to give a task to; a plan without people runs on
 *  nameless places, and the draft drops them again. */
const PLACE = /^#\d+$/

/** What is wrong with a plan request. The message is for the agent; `code` and
 *  `detail` let the window say it in the person's language. */
export class PlanRequestError extends Error {
  constructor(
    readonly code: PlanErrorCode,
    readonly detail: string,
    message: string
  ) {
    super(message)
  }
}

/** The planner's input for `request`, or a PlanRequestError naming what is wrong. */
export function buildPlanInput(
  tasks: readonly ProjectTask[],
  people: readonly Person[],
  board: Board,
  request: PlanRequest,
  today: string
): PlanInput {
  const done = new Set(board.columns.filter((column) => column.complete).map((c) => c.id))
  const byId = new Map(tasks.map((task) => [task.id, task]))
  const unknownTasks = (request.taskIds ?? []).filter((id) => !byId.has(id))
  if (unknownTasks.length)
    throw new PlanRequestError(
      'unknownTasks',
      unknownTasks.join(', '),
      `unknown tasks: ${unknownTasks.join(', ')}`
    )
  const chosen = request.taskIds
    ? [...new Set(request.taskIds)].map((id) => byId.get(id)!)
    : tasks.filter((task) => !done.has(task.status))
  if (chosen.length === 0) throw new PlanRequestError('noTasks', '', 'no tasks to plan')

  const pool = request.peopleIds
    ? [...new Set(request.peopleIds)].map((id) => {
        const person = people.find((one) => one.id === id)
        if (!person) throw new PlanRequestError('unknownPerson', id, `unknown person: ${id}`)
        return person
      })
    : [...people]
  for (const [taskId, personId] of Object.entries(request.pins ?? {})) {
    if (!pool.some((person) => person.id === personId)) {
      throw new PlanRequestError(
        'pinOutside',
        personId,
        `task ${taskId} is pinned to ${personId}, who is not in the plan`
      )
    }
  }

  const start = request.start ?? today
  if (!isPlanDate(start))
    throw new PlanRequestError('badStart', start, `start is not a date: ${start}`)
  const holidays = (request.holidays ?? []).filter(isPlanDate)

  // Without a role from the request, a task's label that is someone's role is its role:
  // a task tagged «чертежи» goes to the people who draw.
  const roles = new Map(
    pool.flatMap((person) => person.roles.map((role) => [role.trim().toLowerCase(), role]))
  )
  const inPlan = new Set(chosen.map((task) => task.id))
  const nameless = pool.length === 0
  const places = Math.min(MAX_PARALLEL, Math.max(1, Math.floor(request.parallel ?? 1) || 1))
  const has = (person: Person, role: string): boolean =>
    person.roles.some((one) => one.trim().toLowerCase() === role.trim().toLowerCase())
  const assigned = (task: ProjectTask, role?: string): string | undefined =>
    task.assignees.find((id) =>
      pool.some((person) => person.id === id && (!role || has(person, role)))
    )
  const fixed = tasks
    .filter((task) => !inPlan.has(task.id))
    .map((task) => ({ id: task.id, due: task.due, done: done.has(task.status) }))

  return {
    start,
    holidays,
    people: nameless
      ? Array.from({ length: places }, (_, i) => ({ id: `#${i + 1}`, roles: [] }))
      : pool.map((person) => ({ id: person.id, roles: person.roles, away: person.away })),
    fixed,
    // A person is not given a planned task on a day another open task of theirs takes.
    busy: tasks
      .filter((task) => !inPlan.has(task.id) && !done.has(task.status) && task.start && task.due)
      .flatMap((task) =>
        task.assignees.map((personId) => ({ personId, from: task.start, to: task.due }))
      ),
    tasks: chosen.map((task) => ({
      id: task.id,
      type: task.type,
      priority: task.priority,
      effortHours: task.timeEstimate,
      dependencies: task.dependencies,
      role: nameless ? undefined : (request.roles?.[task.id] ?? roleFromTags(task.tags, roles)),
      // Who the task is already assigned to keeps it (T141): another choice is an explicit
      // pin, or a role that person does not have.
      pinned: request.pins?.[task.id] ?? assigned(task, request.roles?.[task.id])
    }))
  }
}

/** The draft that goes on the Gantt chart. `base` remembers each task's version, so a
 *  task changed after the plan was counted is not overwritten by «Применить». */
export function draftFrom(
  result: PlanResult,
  tasks: readonly ProjectTask[],
  by: PlanDraft['by'],
  now: string,
  request?: string
): PlanDraft {
  const version = new Map(tasks.map((task) => [task.id, task.updatedAt]))
  const items: PlanDraftItem[] = result.assignments.map((one) => ({
    taskId: one.taskId,
    personId: one.personId && PLACE.test(one.personId) ? null : one.personId,
    start: one.start,
    due: one.due
  }))
  const places = new Set(
    result.assignments.flatMap((one) =>
      one.personId && PLACE.test(one.personId) ? [one.personId] : []
    )
  )
  const inResult = new Set(result.assignments.map((one) => one.taskId))
  const assumed = tasks
    .filter((task) => inResult.has(task.id) && task.type !== 'milestone' && !task.timeEstimate)
    .map((task) => task.id)
  const base: Record<string, string> = {}
  for (const one of [
    ...items.map((item) => item.taskId),
    ...result.unplaced.map((u) => u.taskId)
  ]) {
    base[one] = version.get(one) ?? ''
  }
  return {
    id: `plan-${Date.parse(now) || 0}`,
    createdAt: now,
    by,
    ...(request ? { request } : {}),
    items,
    unplaced: result.unplaced,
    finish: result.finish,
    assumed,
    ...(places.size ? { parallel: places.size } : {}),
    base
  }
}

/** What «Применить» changes on each task, and the tasks changed since the plan was
 *  counted (those are left alone and named). A task given to somebody
 *  new leaves its former people; the agent assignee (T103) stays. */
export function applyPlan(
  draft: PlanDraft,
  tasks: readonly ProjectTask[],
  agentAssignee: string
): { patches: { id: string; patch: Partial<ProjectTask> }[]; stale: string[]; gone: string[] } {
  const byId = new Map(tasks.map((task) => [task.id, task]))
  const patches: { id: string; patch: Partial<ProjectTask> }[] = []
  const stale: string[] = []
  const gone: string[] = []
  for (const item of draft.items) {
    const task = byId.get(item.taskId)
    if (!task) {
      gone.push(item.taskId)
      continue
    }
    if (task.updatedAt !== draft.base[item.taskId]) {
      stale.push(item.taskId)
      continue
    }
    const patch: Partial<ProjectTask> = { start: item.start, due: item.due }
    if (item.personId !== null) {
      // Whoever the task already belongs to keeps it, together with those they share it with.
      patch.assignees = task.assignees.includes(item.personId)
        ? task.assignees
        : [item.personId, ...(task.assignees.includes(agentAssignee) ? [agentAssignee] : [])]
    }
    if (patch.start !== task.start || patch.due !== task.due || patch.assignees) {
      patches.push({ id: task.id, patch })
    }
  }
  return { patches, stale, gone }
}

function roleFromTags(
  tags: readonly string[],
  roles: ReadonlyMap<string, string>
): string | undefined {
  for (const tag of tags) {
    const role = roles.get(tag.trim().toLowerCase())
    if (role) return role
  }
  return undefined
}
