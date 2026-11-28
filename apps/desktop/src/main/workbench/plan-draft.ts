// The plan draft (task T102, UR59): what the planner is asked, and what «Применить»
// writes. Pure — the host runs the planner in a worker thread and keeps the draft.
//
// The agent (or the person) says which tasks, which people, who fits what; the tasks'
// own effort, priority and dependencies do the rest. The draft lies on the Gantt chart
// until the person applies or rejects it; the agent never applies it.

import type { PlanDraft, PlanDraftItem, ProjectTask } from '../../shared/workbench'

import type { Board, Person } from './people-board'
import { isPlanDate, type PlanInput, type PlanResult } from './plan-pure'

export interface PlanRequest {
  /** The tasks to plan; absent — every task not in a «done» column. */
  taskIds?: readonly string[]
  /** The people to plan on; absent — everyone in people.yaml. */
  peopleIds?: readonly string[]
  /** Task id → the role it needs; absent — the task's first label that is a role. */
  roles?: Readonly<Record<string, string>>
  /** Task id → the person it is pinned to. */
  pins?: Readonly<Record<string, string>>
  /** First day of work; absent — today. */
  start?: string
  holidays?: readonly string[]
}

export type PlanErrorCode =
  'unknownTasks' | 'noTasks' | 'unknownPerson' | 'noPeople' | 'pinOutside' | 'badStart'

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
  if (pool.length === 0)
    throw new PlanRequestError('noPeople', '', 'no people to plan on: fill people.yaml')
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
  const fixed = tasks
    .filter((task) => !inPlan.has(task.id))
    .map((task) => ({ id: task.id, due: task.due, done: done.has(task.status) }))

  return {
    start,
    holidays,
    people: pool.map((person) => ({ id: person.id, roles: person.roles, away: person.away })),
    fixed,
    tasks: chosen.map((task) => ({
      id: task.id,
      type: task.type,
      priority: task.priority,
      effortHours: task.timeEstimate,
      dependencies: task.dependencies,
      role: request.roles?.[task.id] ?? roleFromTags(task.tags, roles),
      pinned: request.pins?.[task.id]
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
    personId: one.personId,
    start: one.start,
    due: one.due
  }))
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
    base
  }
}

/** What «Применить» changes on each task, and the tasks changed since the plan was
 *  counted (those are left alone and named). A person keeps their other assignees out:
 *  the plan names who does the task; the agent assignee (T103) stays. */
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
      patch.assignees = [
        item.personId,
        ...(task.assignees.includes(agentAssignee) ? [agentAssignee] : [])
      ]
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
