// The agent's tools for the project's tasks (task T99, decision 0025, UR62).
//
// The `aec-workbench` MCP server (`mcp-server.ts`) lists these tools and calls
// `callWorkbenchTool`; nothing here knows HTTP or Electron, so the tests call it
// directly. Every change goes through the task service with the agent as the actor
// and the id of the agent's request (`agent-request.ts`), which is what lets a
// person undo «the agent's changes of this request».
//
// Two kinds of change ask the person first, in a dialog of the program, not in the
// chat: deleting a task, and one call that changes more than five tasks. The agent
// cannot answer that dialog for the person — the answer comes from the window.

import { mainT } from '../i18n'

import type { PlanDraft } from '../../shared/workbench'

import { CanvasError } from './canvas-store'
import {
  callCanvasTool,
  CANVAS_TOOL_NAMES,
  CANVAS_TOOLS,
  type CanvasToolHost,
  type ToolContent
} from './canvas-tools'
import type { Board, Person } from './people-board'
import { PlanRequestError, type PlanRequest } from './plan-draft'
import type { ProjectTask } from './task-file'
import { TaskServiceError, type Actor, type TaskPatch, type TaskService } from './task-service'

/** More tasks than this in one call need the person's yes (UR62). */
export const BULK_CONFIRM_LIMIT = 5

export interface ToolDefinition {
  name: string
  description: string
  inputSchema: { type: 'object'; properties: Record<string, unknown>; required?: string[] }
}

export interface ToolContext {
  /** The open project's task service, or null when no local project is open. */
  service: () => TaskService | null
  /** The agent's request now running; every change of this call belongs to it. */
  request: () => { id: string; text: string }
  /** Asks the person in a dialog; true only on their explicit yes. */
  confirm: (question: { message: string; detail: string }) => Promise<boolean>
  /** Task T102: counts a plan and puts it on the Gantt chart as the draft. */
  plan?: (request: PlanRequest) => Promise<PlanDraft>
  /** Task T106: the project's canvases and the hidden window that draws them. */
  canvas?: CanvasToolHost
}

export interface ToolResult {
  [key: string]: unknown
  content: ToolContent[]
  isError?: boolean
}

const STRING_LIST = { type: 'array', items: { type: 'string' } }
const DATE = { type: 'string', description: 'YYYY-MM-DD, or "" to clear' }

/** The fields the agent may set on a task; the same shape for create and update. */
const TASK_FIELDS: Record<string, unknown> = {
  title: { type: 'string' },
  description: { type: 'string', description: 'Markdown body of the task' },
  status: { type: 'string', description: 'A column id from board_get' },
  priority: { type: 'string', enum: ['critical', 'high', 'medium', 'low'] },
  type: { type: 'string', enum: ['task', 'milestone', 'subtask'] },
  start: DATE,
  due: DATE,
  progress: { type: 'number', minimum: 0, maximum: 100 },
  assignees: { ...STRING_LIST, description: 'Person ids from people_list, or "agent"' },
  tags: STRING_LIST,
  dependencies: { ...STRING_LIST, description: 'Ids of tasks that must finish first' },
  timeEstimate: { type: 'number', description: 'Hours' },
  parentId: { type: ['string', 'null'], description: 'Parent task id, or null for top level' },
  attachments: {
    type: 'array',
    description: 'Files the task points at; never copied or changed',
    items: {
      type: 'object',
      properties: {
        source: { type: 'string', description: '"project" or a connected source id' },
        path: { type: 'string' }
      },
      required: ['source', 'path']
    }
  }
}

const PATCH_KEYS = Object.keys(TASK_FIELDS)

export const WORKBENCH_TOOLS: ToolDefinition[] = (
  [
    {
      name: 'tasks_list',
      description:
        "List the project's tasks (the person's task manager, not the agents' board). " +
        'Filters are optional and combine.',
      inputSchema: {
        type: 'object',
        properties: {
          status: { type: 'string' },
          assignee: { type: 'string' },
          query: { type: 'string', description: 'Words in the title or description' }
        }
      }
    },
    {
      name: 'task_get',
      description: 'One task with its description, attachments and comments.',
      inputSchema: { type: 'object', properties: { id: { type: 'string' } }, required: ['id'] }
    },
    {
      name: 'task_create',
      description: 'Create a task of the project.',
      inputSchema: { type: 'object', properties: TASK_FIELDS, required: ['title'] }
    },
    {
      name: 'task_update',
      description: 'Change fields of one task. Only the fields given change.',
      inputSchema: {
        type: 'object',
        properties: { id: { type: 'string' }, ...TASK_FIELDS },
        required: ['id']
      }
    },
    {
      name: 'tasks_update_many',
      description:
        `Apply the same change to several tasks. More than ${BULK_CONFIRM_LIMIT} tasks ` +
        'ask the person in a dialog first.',
      inputSchema: {
        type: 'object',
        properties: {
          ids: STRING_LIST,
          patch: { type: 'object', properties: TASK_FIELDS }
        },
        required: ['ids', 'patch']
      }
    },
    {
      name: 'task_delete',
      description:
        'Delete a task. Always asks the person in a dialog first; its subtasks stay as ' +
        'top-level tasks.',
      inputSchema: { type: 'object', properties: { id: { type: 'string' } }, required: ['id'] }
    },
    {
      name: 'task_comment',
      description: 'Add a comment to a task (for example the result of work on it).',
      inputSchema: {
        type: 'object',
        properties: { id: { type: 'string' }, text: { type: 'string' } },
        required: ['id', 'text']
      }
    },
    {
      name: 'people_list',
      description: "The project's people: id, name, roles, colour.",
      inputSchema: { type: 'object', properties: {} }
    },
    {
      name: 'people_set',
      description: "Replace the project's people list (send the whole list).",
      inputSchema: {
        type: 'object',
        properties: {
          people: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                id: { type: 'string' },
                name: { type: 'string' },
                roles: STRING_LIST,
                color: { type: 'string' },
                away: {
                  type: 'array',
                  description: 'Days off, inclusive; the planner skips them',
                  items: {
                    type: 'object',
                    properties: { from: DATE, to: DATE },
                    required: ['from']
                  }
                }
              },
              required: ['name']
            }
          }
        },
        required: ['people']
      }
    },
    {
      name: 'plan_schedule',
      description:
        'Lay the tasks out across people: the program counts exact dates from each ' +
        "task's effort (timeEstimate, hours), dependencies and priority — no person gets " +
        'two tasks on a day, weekends and days away are skipped. You decide who fits ' +
        'what: pass the role each task needs and pin tasks to people. The result is a ' +
        'DRAFT on the Gantt chart; the person applies or rejects it there — explain it ' +
        'to them in words. Set timeEstimate on tasks first if it is missing (a task ' +
        'without it counts as one day; "assumed" names those). A task already assigned to ' +
        'one of the people of the plan stays with them unless you pin it elsewhere; one of ' +
        'somebody left out of people_ids goes to the people of the plan. People are not ' +
        'required: with none in the project (or people_ids: []) only dates are counted.',
      inputSchema: {
        type: 'object',
        properties: {
          task_ids: { ...STRING_LIST, description: 'Tasks to plan; omit for every open task' },
          people_ids: {
            ...STRING_LIST,
            description: 'People to plan on; omit for everyone; [] for dates without people'
          },
          parallel: {
            type: 'number',
            description: 'Without people only: how many tasks go at the same time (1 by default)'
          },
          roles: {
            type: 'object',
            description: 'Task id → the role it needs (a role from people_list)',
            additionalProperties: { type: 'string' }
          },
          pins: {
            type: 'object',
            description: 'Task id → the person id it must go to',
            additionalProperties: { type: 'string' }
          },
          start: { type: 'string', description: 'First working day, YYYY-MM-DD; omit for today' },
          holidays: { ...STRING_LIST, description: 'Days off for everyone, YYYY-MM-DD' }
        }
      }
    },
    {
      name: 'board_get',
      description: 'The columns of the task board (status ids, labels, which mean done).',
      inputSchema: { type: 'object', properties: {} }
    },
    {
      name: 'agent_requests',
      description:
        'Recent requests in which the agent changed tasks, newest first, with what each ' +
        'changed — to find the request to undo.',
      inputSchema: { type: 'object', properties: { limit: { type: 'number' } } }
    },
    {
      name: 'agent_request_undo',
      description:
        'Undo every task change the agent made in one request. A task the person changed ' +
        'after the agent is a conflict: the person is asked in a dialog whether to overwrite it.',
      inputSchema: {
        type: 'object',
        properties: { request_id: { type: 'string' } },
        required: ['request_id']
      }
    }
  ] as ToolDefinition[]
).concat(CANVAS_TOOLS)

export type UndoOutcome =
  { kind: 'done'; restored: string[]; kept: string[] } | { kind: 'nothing' } | { kind: 'declined' }

/** «Отменить правки агента за этот запрос», for the agent's tool and the person's
 *  button alike (UR62): an undo that deletes what the request created, or puts back
 *  more than five tasks, asks first; objects changed after the agent are overwritten
 *  only on a second yes. */
export async function undoRequestAsking(
  service: TaskService,
  request: string,
  actor: Actor,
  confirm: ToolContext['confirm']
): Promise<UndoOutcome> {
  const plan = await service.planUndo(request)
  if (plan.changes === 0) return { kind: 'nothing' }
  if (plan.deletes.length > 0 || plan.tasks > BULK_CONFIRM_LIMIT) {
    const yes = await confirm({
      message: mainT('tasks.agent.confirmUndo', plan.tasks, plan.deletes.length),
      detail: plan.deletes.map((title) => `• ${title}`).join('\n')
    })
    if (!yes) return { kind: 'declined' }
  }
  let overwrite: string[] = []
  if (plan.conflicts.length) {
    const yes = await confirm({
      message: mainT('tasks.agent.confirmUndoConflict', plan.conflicts.length),
      detail: plan.conflicts.map((conflict) => `• ${conflict.label}`).join('\n')
    })
    if (yes) overwrite = plan.conflicts.map((conflict) => conflict.key)
  }
  return { kind: 'done', ...(await service.undoAgentRequest(request, actor, { overwrite })) }
}

/** Requests whose date moves the person already accepted past the limit. */
const datesAgreed = new Set<string>()

function movesDates(patch: TaskPatch): boolean {
  return 'start' in patch || 'due' in patch
}

/** UR62: moving the dates of more than five tasks asks first — counted over the whole
 *  request (review T107), so a chain of single updates asks too. Asked once per request. */
async function datesAllowed(
  service: TaskService,
  request: string,
  ids: readonly string[],
  patch: TaskPatch,
  ctx: ToolContext
): Promise<boolean> {
  if (!movesDates(patch) || datesAgreed.has(request)) return true
  const changing = ids.filter((id) => {
    const task = service.get(id)
    return (
      !!task &&
      (('start' in patch && patch.start !== task.start) ||
        ('due' in patch && patch.due !== task.due))
    )
  })
  if (changing.length === 0) return true
  const moved = await service.datesMovedIn(request)
  const all = new Set([...moved, ...changing])
  if (all.size <= BULK_CONFIRM_LIMIT || changing.every((id) => moved.has(id))) return true
  const yes = await ctx.confirm({
    message: mainT('tasks.agent.confirmDates', all.size),
    detail: [...all].map((id) => `• ${service.get(id)?.title ?? id}`).join('\n')
  })
  if (yes) datesAgreed.add(request)
  return yes
}

function ok(value: unknown): ToolResult {
  return { content: [{ type: 'text', text: JSON.stringify(value, null, 1) }] }
}

function fail(message: string): ToolResult {
  return { content: [{ type: 'text', text: message }], isError: true }
}

function str(value: unknown): string {
  return typeof value === 'string' ? value : ''
}

function record(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {}
}

/** The fields of a patch the agent may set, nothing else. */
function patchFrom(args: Record<string, unknown>): TaskPatch {
  const patch: Record<string, unknown> = {}
  for (const key of PATCH_KEYS) if (key in args) patch[key] = args[key]
  return patch as TaskPatch
}

/** A task as the agent reads it in a list: no description or comments. */
function brief(task: ProjectTask): Record<string, unknown> {
  return {
    id: task.id,
    title: task.title,
    status: task.status,
    priority: task.priority,
    start: task.start,
    due: task.due,
    progress: task.progress,
    assignees: task.assignees,
    parentId: task.parentId,
    dependencies: task.dependencies
  }
}

function people(value: unknown): Person[] {
  if (!Array.isArray(value)) return []
  return value.map((raw) => {
    const entry = record(raw)
    return {
      id: str(entry.id),
      name: str(entry.name),
      roles: Array.isArray(entry.roles) ? entry.roles.map(String) : [],
      color: str(entry.color),
      ...(Array.isArray(entry.away)
        ? {
            away: entry.away.map((range) => {
              const one = record(range)
              return { from: str(one.from), to: str(one.to) || str(one.from) }
            })
          }
        : {})
    }
  })
}

export async function callWorkbenchTool(
  name: string,
  rawArgs: unknown,
  ctx: ToolContext
): Promise<ToolResult> {
  const service = ctx.service()
  if (!service) return fail(mainT('tasks.agent.noProject'))
  const args = record(rawArgs)
  const { id: requestId, text: requestText } = ctx.request()
  const actor: Actor = { kind: 'agent', request: requestId, text: requestText }
  try {
    switch (name) {
      case 'tasks_list': {
        const status = str(args.status)
        const assignee = str(args.assignee)
        const query = str(args.query).toLowerCase()
        const tasks = service
          .list()
          .filter((task) => !status || task.status === status)
          .filter((task) => !assignee || task.assignees.includes(assignee))
          .filter(
            (task) => !query || `${task.title}\n${task.description}`.toLowerCase().includes(query)
          )
        return ok(tasks.map(brief))
      }
      case 'task_get': {
        const task = service.get(str(args.id))
        return task ? ok(task) : fail(mainT('tasks.agent.noTask', str(args.id)))
      }
      case 'task_create':
        return ok(await service.create(patchFrom(args), actor))
      case 'task_update': {
        const patch = patchFrom(args)
        if (!(await datesAllowed(service, requestId, [str(args.id)], patch, ctx))) {
          return fail(mainT('tasks.agent.declined'))
        }
        return ok(await service.update(str(args.id), patch, actor))
      }
      case 'tasks_update_many': {
        const ids = Array.isArray(args.ids) ? [...new Set(args.ids.map(String))] : []
        const missing = ids.filter((id) => !service.get(id))
        if (missing.length) return fail(mainT('tasks.agent.noTask', missing.join(', ')))
        const patch = patchFrom(record(args.patch))
        if (ids.length > BULK_CONFIRM_LIMIT) {
          const yes = await ctx.confirm({
            message: mainT('tasks.agent.confirmMany', ids.length),
            detail: ids.map((id) => `• ${service.get(id)?.title ?? id}`).join('\n')
          })
          if (!yes) return fail(mainT('tasks.agent.declined'))
          if (movesDates(patch)) datesAgreed.add(requestId)
        } else if (!(await datesAllowed(service, requestId, ids, patch, ctx))) {
          return fail(mainT('tasks.agent.declined'))
        }
        return ok((await service.updateMany(ids, patch, actor)).map(brief))
      }
      case 'task_delete': {
        const task = service.get(str(args.id))
        if (!task) return fail(mainT('tasks.agent.noTask', str(args.id)))
        const yes = await ctx.confirm({
          message: mainT('tasks.agent.confirmDelete', task.title),
          detail: mainT('tasks.agent.confirmDeleteDetail')
        })
        if (!yes) return fail(mainT('tasks.agent.declined'))
        await service.remove(task.id, actor)
        return ok({ deleted: task.id })
      }
      case 'task_comment':
        return ok(
          await service.addComment(
            str(args.id),
            { author: mainT('tasks.agent.author'), text: str(args.text) },
            actor
          )
        )
      case 'people_list':
        return ok(service.getPeople())
      case 'people_set': {
        const next = people(args.people)
        const names = new Set(next.map((person) => person.name.trim().toLowerCase()))
        const ids = new Set(next.map((person) => person.id))
        // Gone by name, or by id (review T107): a changed id leaves the person's tasks
        // assigned to no one, the same as removing them.
        const dropped = service
          .getPeople()
          .filter((person) => !names.has(person.name.trim().toLowerCase()) || !ids.has(person.id))
        if (dropped.length) {
          const yes = await ctx.confirm({
            message: mainT('tasks.agent.confirmPeople', dropped.length),
            detail: dropped.map((person) => `• ${person.name}`).join('\n')
          })
          if (!yes) return fail(mainT('tasks.agent.declined'))
        }
        return ok(await service.setPeople(next, actor))
      }
      case 'plan_schedule': {
        if (!ctx.plan) return fail('planning is not available')
        const strings = (value: unknown): Record<string, string> =>
          Object.fromEntries(
            Object.entries(record(value)).filter((pair): pair is [string, string] => {
              return typeof pair[1] === 'string'
            })
          )
        const list = (value: unknown): string[] | undefined =>
          Array.isArray(value) ? value.map(String) : undefined
        const draft = await ctx.plan({
          taskIds: list(args.task_ids),
          peopleIds: list(args.people_ids),
          roles: strings(args.roles),
          pins: strings(args.pins),
          start: typeof args.start === 'string' && args.start ? args.start : undefined,
          parallel: typeof args.parallel === 'number' ? args.parallel : undefined,
          holidays: list(args.holidays)
        })
        const title = new Map(service.list().map((task) => [task.id, task.title]))
        const name = new Map(service.getPeople().map((person) => [person.id, person.name]))
        return ok({
          draft: draft.id,
          finish: draft.finish,
          tasks: draft.items.map((item) => ({
            id: item.taskId,
            title: title.get(item.taskId),
            person: item.personId ? name.get(item.personId) : null,
            start: item.start,
            due: item.due
          })),
          unplaced: draft.unplaced.map((one) => ({
            id: one.taskId,
            title: title.get(one.taskId),
            reason: one.reason
          })),
          assumed: (draft.assumed ?? []).map((id) => title.get(id)),
          note: mainT('tasks.plan.agentNote')
        })
      }
      case 'board_get':
        return ok(service.getBoard() satisfies Board)
      case 'agent_requests': {
        const limit = typeof args.limit === 'number' ? Math.max(1, Math.floor(args.limit)) : 10
        return ok(await service.agentRequests(limit))
      }
      case 'agent_request_undo': {
        const outcome = await undoRequestAsking(service, str(args.request_id), actor, ctx.confirm)
        if (outcome.kind === 'nothing') return fail(mainT('tasks.agent.nothingToUndo'))
        if (outcome.kind === 'declined') return fail(mainT('tasks.agent.declined'))
        return ok({ restored: outcome.restored, kept: outcome.kept })
      }
      default:
        if (CANVAS_TOOL_NAMES.has(name) && ctx.canvas) {
          return await callCanvasTool(name, args, {
            service,
            host: ctx.canvas,
            actor,
            confirm: ctx.confirm
          })
        }
        return fail(`unknown tool ${name}`)
    }
  } catch (error) {
    if (
      error instanceof TaskServiceError ||
      error instanceof PlanRequestError ||
      error instanceof CanvasError
    ) {
      return fail(error.message)
    }
    throw error
  }
}
