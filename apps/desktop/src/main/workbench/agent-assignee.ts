// The assignee «агент» (task T103, UR58): a person assigns a task to AECPilot, and the
// agent takes it at once — in a new chat of the project, with the task's text and
// attachments. When its turn ends, the answer goes into the task as a comment and the
// task moves to «На проверку».
//
// Only the person's assignment starts the work: the agent assigning a task to itself
// starts nothing, so this brings in no autonomous background work. The result is
// written as the agent's change of the same request its turn opened, so «undo the
// agent's changes of this request» takes it back together with whatever its tools did.
//
// The gateway side (create a session, attach, submit, watch for the turn's end) is the
// main process's; it is handed in as `AgentSessionRunner`, so this file is tested
// without a gateway.

import type { ProjectTask } from '../../shared/workbench'

import type { Actor, TaskService } from './task-service'

/** The assignee id that hands the task to the agent (the board's «AECPilot»). */
export const AGENT_ASSIGNEE = 'agent'
/** The author of the agent's comments. */
export const AGENT_AUTHOR = 'AECPilot'
/** The column a finished task moves to, when the board has it. */
export const REVIEW_STATUS = 'review'
const WORKING_STATUS = 'in-progress'
/** An answer longer than this is cut in the comment; the chat keeps it whole. */
const COMMENT_LIMIT = 20_000

export interface TurnEnd {
  status: 'complete' | 'error' | 'interrupted'
  text: string
}

export interface AgentSessionRunner {
  /** Starts a new chat of the open project with `text` and calls `onEnd` once when the
   *  turn ends. `request` is the agent's request that turn opened. */
  start(
    text: string,
    onEnd: (end: TurnEnd) => void
  ): Promise<{ sessionId: string; request: { id: string; text: string } }>
}

export interface AgentAssigneeLabels {
  prompt: (input: { title: string; id: string; due: string; body: string; files: string }) => string
  noFiles: string
  failed: (status: string, text: string) => string
  notStarted: (error: string) => string
  /** Said when the turn ran past `AGENT_TURN_LIMIT_MS`. */
  tooLong: string
}

/** True when this change gave the task to the agent: it was not the agent's before. */
export function handedToAgent(before: ProjectTask | null, after: ProjectTask): boolean {
  return after.assignees.includes(AGENT_ASSIGNEE) && !before?.assignees.includes(AGENT_ASSIGNEE)
}

/** The prompt of the new chat: the task, its description and where its files are. */
export function agentTaskPrompt(
  task: ProjectTask,
  files: readonly string[],
  labels: AgentAssigneeLabels
): string {
  return labels.prompt({
    title: task.title,
    id: task.id,
    due: task.due,
    body: task.description.trim(),
    files: files.length ? files.map((file) => `- ${file}`).join('\n') : labels.noFiles
  })
}

/** A turn longer than this is not waited for any more (review T107): the task leaves
 *  «в работе у агента», the chat keeps whatever the agent still does. */
export const AGENT_TURN_LIMIT_MS = 6 * 60 * 60 * 1000

/** The running hand-overs by task id, each with the way to end it without its turn. */
const running = new Map<string, (end: TurnEnd) => void>()

/** The connection to the core dropped or was replaced: the turns' ends will not come
 *  back on it. Each running hand-over is closed with `text` (review T107). */
export function abandonAgentRuns(text: string): void {
  for (const stop of [...running.values()]) stop({ status: 'interrupted', text })
}

/** Hands `task` to the agent. Never throws: a failure lands in the task as a comment. */
export async function handOverToAgent(
  svc: TaskService,
  task: ProjectTask,
  files: readonly string[],
  runner: AgentSessionRunner | null,
  labels: AgentAssigneeLabels
): Promise<void> {
  if (running.has(task.id)) return
  const statuses = new Set(svc.getBoard().columns.map((column) => column.id))
  if (!runner) {
    // Full review 2026-12-02 (L16): the caller does not wait for this, so a failed write
    // is logged here rather than left as an unhandled rejection.
    await note(svc, task.id, labels.notStarted('no gateway'), { kind: 'human' }).catch(logFailure)
    return
  }
  let finished = false
  let actor: Actor = { kind: 'human' }
  // Set once the hand-over is registered, below; `finish` only runs after that.
  const limit: { timer?: NodeJS.Timeout } = {}
  const finish = async (end: TurnEnd, by: Actor): Promise<void> => {
    if (finished) return
    finished = true
    clearTimeout(limit.timer)
    running.delete(task.id)
    // The project may have been switched meanwhile: the result still goes into its own
    // project's task file (review T107).
    await svc.withOpen(async (open) => {
      if (!open.get(task.id)) return
      if (end.status === 'complete') {
        const text = end.text.trim() || '—'
        await note(open, task.id, cut(text), by)
        if (statuses.has(REVIEW_STATUS)) await open.update(task.id, { status: REVIEW_STATUS }, by)
      } else {
        await note(open, task.id, labels.failed(end.status, cut(end.text.trim())), by)
      }
    })
  }
  const early: { end: TurnEnd | null } = { end: null }
  const end = (result: TurnEnd): void => {
    // The turn can end before `start` returns (a short answer on a fast core).
    if (actor.kind === 'human') early.end = result
    else void finish(result, actor).catch(logFailure)
  }
  running.set(task.id, end)
  limit.timer = setTimeout(
    () => end({ status: 'interrupted', text: labels.tooLong }),
    AGENT_TURN_LIMIT_MS
  )
  limit.timer.unref?.()
  let started: Awaited<ReturnType<AgentSessionRunner['start']>>
  try {
    started = await runner.start(agentTaskPrompt(task, files, labels), end)
  } catch (error) {
    running.delete(task.id)
    clearTimeout(limit.timer)
    finished = true
    const message = error instanceof Error ? error.message : String(error)
    await note(svc, task.id, labels.notStarted(message), { kind: 'human' }).catch(logFailure)
    return
  }
  // L16: the chat has started, so the agent is working whatever happens to the status
  // below; a failed status change must not mark the task «не начато» and drop the result.
  actor = { kind: 'agent', request: started.request.id, text: started.request.text }
  if (statuses.has(WORKING_STATUS) && svc.get(task.id)?.status !== WORKING_STATUS) {
    await svc.update(task.id, { status: WORKING_STATUS }, actor).catch(logFailure)
  }
  if (early.end) await finish(early.end, actor).catch(logFailure)
}

function cut(text: string): string {
  return text.length > COMMENT_LIMIT ? `${text.slice(0, COMMENT_LIMIT)}…` : text
}

async function note(svc: TaskService, id: string, text: string, actor: Actor): Promise<void> {
  if (!svc.get(id)) return
  await svc.addComment(id, { author: AGENT_AUTHOR, text }, actor)
}

function logFailure(error: unknown): void {
  console.warn('[workbench] the agent assignee could not write its result:', error)
}

export function resetAgentAssigneeForTest(): void {
  running.clear()
}
