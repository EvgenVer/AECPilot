// The task service's place in the main process (task T98, decision 0025).
//
// One service per open project: `openWorkbench` starts it with the project and
// replaces it on a switch, the vault watcher hands it the changed paths, and every
// change it makes or sees goes to all windows as `tasks:changed`. The windows (T100,
// T101) and the agent's MCP tools (T99) reach it through `currentWorkbench()`.
//
// In the «server + laptop» mode the service is not started: the files live on the
// server, and decision 0025 turns the board off there (UR63).

import { BrowserWindow, dialog, ipcMain } from 'electron'

import { constants as fsConstants, existsSync } from 'node:fs'
import { copyFile, mkdir, stat } from 'node:fs/promises'
import path from 'node:path'

import { mainT } from '../i18n'

import type { PlanDraft } from '../../shared/workbench'
import { computeSchedule } from '../../shared/vendor/dotpm/scheduler'

import { handedToAgent, handOverToAgent, type AgentSessionRunner } from './agent-assignee'
import { currentAgentRequest, trackAgentRequestProject } from './agent-request'
import {
  attachmentFor,
  attachmentPath,
  copyTarget,
  mergeAttachments,
  type SourceRoot
} from './attachments-pure'
import { helperJob } from './canvas-helper'
import { broadcastCanvasChange } from './canvas-host'
import { canvasChanged, readCanvasElements, restoreCanvas } from './canvas-tools'
import { startWorkbenchMcp, type WorkbenchMcp } from './mcp-server'
import {
  applyPlan,
  buildPlanInput,
  draftFrom,
  PlanRequestError,
  type PlanRequest
} from './plan-draft'
import { isPlanDate } from './plan-pure'
import type { Board, Person } from './people-board'
import type { ProjectTask, TaskAttachment } from './task-file'
import { TaskService, type Actor, type TaskPatch, type WorkbenchChange } from './task-service'
import { callWorkbenchTool, undoRequestAsking, type ToolContext } from './workbench-tools'

let service: TaskService | null = null
let agentServer: Promise<WorkbenchMcp | null> | null = null
let opening: Promise<TaskService | null> = Promise.resolve(null)
/** The folder of the project the service was opened for (T106: its canvases). */
let openVault: string | null = null

function localToday(): string {
  const now = new Date()
  const pad = (value: number): string => String(value).padStart(2, '0')
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`
}

function broadcast(change: WorkbenchChange): void {
  for (const win of BrowserWindow.getAllWindows()) {
    if (!win.isDestroyed()) win.webContents.send('tasks:changed', change)
  }
}

/** Starts the service for `vaultPath` (or none), closing the previous one first. */
export function openWorkbench(vaultPath: string | null): Promise<TaskService | null> {
  const previous = service
  service = null
  openVault = vaultPath
  plan = null
  opening = (async () => {
    await previous?.close()
    if (!vaultPath) return null
    try {
      service = await TaskService.open({
        vaultPath,
        labels: {
          untitled: mainT('tasks.untitled'),
          newTask: mainT('tasks.newTask'),
          undo: {
            people: mainT('tasks.undo.people'),
            board: mainT('tasks.undo.board'),
            canvas: mainT('tasks.undo.canvas')
          },
          statuses: {
            todo: mainT('tasks.status.todo'),
            'in-progress': mainT('tasks.status.inProgress'),
            blocked: mainT('tasks.status.blocked'),
            review: mainT('tasks.status.review'),
            done: mainT('tasks.status.done'),
            cancelled: mainT('tasks.status.cancelled')
          }
        },
        today: localToday,
        onChange: broadcast,
        // Task T106: the agent's canvas changes are undone with the rest of its request.
        canvases: {
          read: (name) => readCanvasElements(vaultPath, name),
          restore: async (name, before, after) => {
            await restoreCanvas(
              vaultPath,
              name,
              before as Parameters<typeof restoreCanvas>[2],
              after as Parameters<typeof restoreCanvas>[3]
            )
            broadcastCanvasChange({ name })
            if (before === null) broadcastCanvasChange({ name: null })
          },
          changed: (step, last, current) =>
            canvasChanged(
              step as Parameters<typeof canvasChanged>[0],
              last as Parameters<typeof canvasChanged>[1],
              current as Parameters<typeof canvasChanged>[2]
            )
        }
      })
      // Windows that opened the board before the project finished loading.
      broadcast({ kind: 'tasks', ids: [] })
      return service
    } catch (error) {
      console.warn('[workbench] task service did not start:', error)
      return null
    }
  })()
  return opening
}

trackAgentRequestProject(() => openVault)

export function currentWorkbench(): TaskService | null {
  return service
}

/** The person's answer to the agent's delete or bulk change (UR62): a modal dialog
 *  over the focused window. «Отклонить» is the default and the Escape answer. */
/** A «yes» later than this is no longer an answer: the core's call (900 s,
 *  `register-aec-workbench.mjs`) has given up, and the agent has moved on. */
const ANSWER_DEADLINE_MS = 840_000
/** One dialog at a time: parallel tool calls would stack them on top of each other. */
let asking: Promise<unknown> = Promise.resolve()

function askPerson(question: { message: string; detail: string }): Promise<boolean> {
  const next = asking.then(() => askNow(question))
  asking = next.catch(() => undefined)
  return next
}

/** The window the person is looking at: the focused one, else a visible one, else the
 *  main window brought back from the tray. Never a hidden helper (quick entry, HUD). */
function dialogParent(): BrowserWindow | undefined {
  const focused = BrowserWindow.getFocusedWindow()
  if (focused?.isVisible()) return focused
  const windows = BrowserWindow.getAllWindows().filter((win) => !win.isDestroyed())
  const visible = windows.find((win) => win.isVisible() && !win.isMinimized())
  if (visible) return visible
  const main =
    windows.find(
      (win) => !/quick-entry|server-keys|workbench.html|[?&]win=/.test(win.webContents.getURL())
    ) ?? windows[0]
  if (main) {
    main.show()
    main.focus()
  }
  return main
}

async function askNow(question: { message: string; detail: string }): Promise<boolean> {
  const asked = Date.now()
  const options: Electron.MessageBoxOptions = {
    type: 'question',
    title: mainT('tasks.agent.dialogTitle'),
    buttons: [mainT('tasks.agent.allow'), mainT('tasks.agent.deny')],
    defaultId: 1,
    cancelId: 1,
    noLink: true,
    message: question.message,
    detail: question.detail
  }
  const parent = dialogParent()
  const { response } = parent
    ? await dialog.showMessageBox(parent, options)
    : await dialog.showMessageBox(options)
  return response === 0 && Date.now() - asked < ANSWER_DEADLINE_MS
}

/** Where the port and token of the running gateway are kept between runs (encrypted). */
export interface AgentServerStore {
  load(): { port: number; token: string } | null
  save(value: { port: number; token: string }): void
  clear(): void
}

/** The port and token for the core's environment — empty until the server is up. */
let agentEnv: Record<string, string> = {}
export function workbenchAgentEnv(): Record<string, string> {
  return agentEnv
}

/** What the agent's tools reach: the open project's service, the request now running,
 *  the person's dialog, the Gantt draft and the canvases. */
function agentToolContext(): ToolContext {
  return {
    // The request's own project only: a turn started in project A that is still running
    // after the person opened B gets no tools, rather than changing B (review T107).
    service: () => {
      const started = currentAgentRequest().vault
      return started && started !== openVault ? null : service
    },
    request: () => currentAgentRequest(),
    confirm: askPerson,
    plan: (request: PlanRequest) => {
      const { id, text: words } = currentAgentRequest()
      return makePlan(request, 'agent', words || id)
    },
    // Task T106: the canvases of the project the service is open for.
    canvas: {
      vaultPath: () => (service ? openVault : null),
      helper: helperJob,
      changed: (name: string | null) => broadcastCanvasChange({ name })
    }
  }
}

/** Task T106, e2e only: the mock gateway starts no MCP client, so the acceptance tests
 *  call the agent's tools here — from the main process (`app.evaluate`), never from a
 *  window. Set only when `AEC_E2E_HOOKS=1` is in the program's environment. */
export function exposeAgentToolsForE2e(note: (text: string) => void): void {
  if (process.env.AEC_E2E_HOOKS !== '1') return
  ;(globalThis as Record<string, unknown>).__aecAgentTool = async (
    name: string,
    args: unknown,
    words: string
  ) => {
    note(words)
    return callWorkbenchTool(name, args, agentToolContext())
  }
}

/**
 * Task T99: starts the `aec-workbench` MCP server once per run; its `env` (port and
 * token) goes to the core gateway at its start.
 *
 * The port and token live as long as the gateway that knows them, not as long as this
 * run: `gateway ensure` adopts a gateway that outlived a crash, and that gateway still
 * carries the values it was started with. So they are kept encrypted in `store` while a
 * gateway may be running, reused when this run starts, and cleared when the program
 * stopped its gateway on quit — the next clean start makes new ones. `portLost` says
 * the old port is now someone else's: a surviving gateway would send its token there,
 * so the caller restarts the gateway before using it.
 *
 * A failure leaves the agent without task tools, never the program without its core.
 */
export async function readyWorkbenchAgentEnv(
  store: AgentServerStore
): Promise<{ env: Record<string, string>; portLost: boolean }> {
  if (agentServer) return { env: agentEnv, portLost: false }
  const ctx = agentToolContext()
  let portLost = false
  const saved = store.load()
  let server: WorkbenchMcp | null = null
  if (saved) {
    server = await startWorkbenchMcp(ctx, saved).catch(() => null)
    portLost = server === null
  }
  server ??= await startWorkbenchMcp(ctx).catch((error: unknown) => {
    console.error('[workbench] MCP server did not start:', error)
    return null
  })
  agentServer = Promise.resolve(server)
  if (server) store.save({ port: server.port, token: server.token })
  agentEnv = server?.env ?? {}
  return { env: agentEnv, portLost }
}

export async function stopWorkbenchAgentServer(): Promise<void> {
  const server = await agentServer
  agentServer = null
  agentEnv = {}
  await server?.close()
}

/** The vault watcher's report; paths are vault-relative with `/`. */
export function workbenchFilesChanged(paths: readonly string[]): void {
  void service?.handleExternal(paths).catch((error: unknown) => {
    console.warn('[workbench] could not re-read tasks:', error)
  })
}

type Reply<T> = { ok: true; value: T } | { ok: false; error: string }

async function withService<T>(job: (svc: TaskService) => Promise<T> | T): Promise<Reply<T>> {
  const svc = service ?? (await opening)
  if (!svc) return { ok: false, error: mainT('tasks.notReady') }
  try {
    return { ok: true, value: await job(svc) }
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : String(error) }
  }
}

function text(value: unknown): string {
  return typeof value === 'string' ? value : ''
}

function patchOf(value: unknown): TaskPatch {
  return value && typeof value === 'object' && !Array.isArray(value) ? (value as TaskPatch) : {}
}

/** A change from a window is always the person's. The agent's tools (T99) pass
 *  their own actor with the request id; nothing a window sends can claim it. */
const HUMAN: Actor = { kind: 'human' }

export function registerWorkbenchIpc(): void {
  ipcMain.handle('tasks:snapshot', () =>
    withService((svc) => ({
      tasks: svc.list(),
      people: svc.getPeople(),
      board: svc.getBoard(),
      plan
    }))
  )
  ipcMain.handle('tasks:create', (_event, input: unknown) =>
    withService(async (svc) => {
      const task = await svc.create(patchOf(input), HUMAN)
      agentTakes(svc, null, task)
      return task
    })
  )
  ipcMain.handle('tasks:update', (_event, id: unknown, patch: unknown) =>
    withService(async (svc) => {
      const before = svc.get(text(id))
      const task = await svc.update(text(id), patchOf(patch), HUMAN)
      agentTakes(svc, before, task)
      return task
    })
  )
  ipcMain.handle('tasks:remove', (_event, id: unknown) =>
    withService((svc) => svc.remove(text(id), HUMAN))
  )
  ipcMain.handle('tasks:comment', (_event, id: unknown, author: unknown, body: unknown) =>
    withService((svc) =>
      svc.addComment(text(id), { author: text(author), text: text(body) }, HUMAN)
    )
  )
  ipcMain.handle(
    'tasks:comment-resolve',
    (_event, id: unknown, author: unknown, at: unknown, resolved: unknown) =>
      withService((svc) =>
        svc.resolveComment(
          text(id),
          { author: text(author), at: text(at) },
          resolved === true,
          HUMAN
        )
      )
  )
  // Task T106: the person's «Правки агента» — the agent's requests and their undo.
  ipcMain.handle('tasks:agent-requests', () => withService((svc) => svc.agentRequests(10)))
  ipcMain.handle('tasks:agent-undo', (_event, request: unknown) =>
    withService(async (svc) => {
      const outcome = await undoRequestAsking(svc, text(request), HUMAN, askPerson)
      if (outcome.kind === 'nothing') throw new Error(mainT('tasks.agent.nothingToUndo'))
      if (outcome.kind === 'declined') return { restored: [], kept: [] }
      return { restored: outcome.restored, kept: outcome.kept }
    })
  )
  ipcMain.handle('tasks:set-people', (_event, people: unknown) =>
    withService((svc) => svc.setPeople(Array.isArray(people) ? (people as Person[]) : [], HUMAN))
  )
  ipcMain.handle('tasks:set-board', (_event, board: unknown) =>
    withService((svc) => svc.setBoard((board ?? { columns: [] }) as Board, HUMAN))
  )
  ipcMain.handle('tasks:plan', (_event, request: unknown) => {
    const raw = (request && typeof request === 'object' ? request : {}) as Record<string, unknown>
    const peopleIds = Array.isArray(raw.peopleIds) ? raw.peopleIds.map(String) : undefined
    const start = typeof raw.start === 'string' && raw.start ? raw.start : undefined
    return withService(() =>
      makePlan({ peopleIds, start }, 'person').catch((error: unknown) => {
        if (error instanceof PlanRequestError) {
          throw new Error(planErrorText(error))
        }
        throw error
      })
    )
  })
  ipcMain.handle('tasks:plan-apply', (_event, id: unknown) =>
    withService((svc) => applyCurrentPlan(svc, text(id)))
  )
  ipcMain.handle('tasks:plan-discard', (_event, id: unknown) =>
    withService(() => {
      if (plan && plan.id === text(id)) {
        plan = null
        broadcast({ kind: 'plan' })
      }
    })
  )
  ipcMain.handle('tasks:move', (_event, id: unknown, start: unknown, due: unknown) =>
    withService((svc) => moveTask(svc, text(id), text(start), text(due)))
  )
}

// ---- the assignee «агент» (task T103, UR58) -----------------------------------------

let agentRunner: (() => AgentSessionRunner | null) | null = null
let agentFiles: (task: ProjectTask) => string[] = () => []

/** The main process hands in how to start a chat of the open project and where a task's
 *  attachments are on disk. */
export function setAgentAssignee(
  runner: () => AgentSessionRunner | null,
  files: (task: ProjectTask) => string[]
): void {
  agentRunner = runner
  agentFiles = files
}

/** The person's change gave the task to the agent: it starts at once (UR58). Only the
 *  windows' handlers call this — the agent's own tools never start a chat. */
function agentTakes(svc: TaskService, before: ProjectTask | null, after: ProjectTask): void {
  if (!handedToAgent(before, after)) return
  void handOverToAgent(svc, after, agentFiles(after), agentRunner?.() ?? null, {
    prompt: (input) =>
      mainT('tasks.agentRun.prompt', input.title, input.id, input.due, input.body, input.files),
    noFiles: mainT('tasks.agentRun.noFiles'),
    failed: (status, words) =>
      mainT(
        'tasks.agentRun.failed',
        mainT(status === 'interrupted' ? 'tasks.agentRun.interrupted' : 'tasks.agentRun.error'),
        words
      ),
    notStarted: (error) => mainT('tasks.agentRun.notStarted', error),
    tooLong: mainT('tasks.agentRun.tooLong')
  })
}

// ---- the plan (task T102, UR59) -----------------------------------------------------

/** A plan request error in the person's language. */
function planErrorText(error: PlanRequestError): string {
  switch (error.code) {
    case 'unknownTasks':
      return mainT('tasks.plan.error.unknownTasks', error.detail)
    case 'noTasks':
      return mainT('tasks.plan.error.noTasks')
    case 'unknownPerson':
      return mainT('tasks.plan.error.unknownPerson', error.detail)
    case 'noPeople':
      return mainT('tasks.plan.error.noPeople')
    case 'pinOutside':
      return mainT('tasks.plan.error.pinOutside', error.detail)
    case 'badStart':
      return mainT('tasks.plan.error.badStart', error.detail)
  }
}

/** The draft on the Gantt chart; one per open project, gone on a switch or a restart. */
let plan: PlanDraft | null = null

/** Counts a plan in a worker thread and puts it on the Gantt chart as the draft. */
export async function makePlan(
  request: PlanRequest,
  by: PlanDraft['by'],
  requestText?: string
): Promise<PlanDraft> {
  const svc = service ?? (await opening)
  if (!svc) throw new Error(mainT('tasks.notReady'))
  const tasks = svc.list()
  const input = buildPlanInput(tasks, svc.getPeople(), svc.getBoard(), request, localToday())
  const { runPlan } = await import('./plan-run')
  const result = await runPlan(input)
  plan = draftFrom(result, tasks, by, new Date().toISOString(), requestText)
  broadcast({ kind: 'plan' })
  return plan
}

/** «Применить»: the person's yes writes the draft's dates and people into the tasks. A
 *  task changed after the plan was counted keeps the change and is named back. */
async function applyCurrentPlan(
  svc: TaskService,
  id: string
): Promise<{ applied: number; stale: string[] }> {
  if (!plan || plan.id !== id) throw new Error(mainT('tasks.plan.gone'))
  const { patches, stale, gone } = applyPlan(plan, svc.list(), 'agent')
  for (const one of patches) await svc.update(one.id, one.patch, HUMAN)
  plan = null
  broadcast({ kind: 'plan' })
  return { applied: patches.length, stale: [...stale, ...gone] }
}

/** A bar moved on the Gantt chart: the task takes the new dates and the tasks waiting on
 *  it move after it (dotpm's scheduler, UR59 «сдвиг задачи сдвигает зависимые»). */
async function moveTask(
  svc: TaskService,
  id: string,
  start: string,
  due: string
): Promise<{ moved: string[] }> {
  if ((start && !isPlanDate(start)) || (due && !isPlanDate(due)) || (start && due && due < start)) {
    throw new Error(mainT('tasks.plan.badDates'))
  }
  await svc.update(id, { start, due }, HUMAN)
  const { patches } = computeSchedule(svc.list(), id, svc.getBoard().columns)
  for (const one of patches) {
    await svc.update(one.taskId, { start: one.start, due: one.due }, HUMAN)
  }
  return { moved: patches.map((one) => one.taskId) }
}

/** The service once the project's tasks are loaded (null without a local project). */
export async function workbenchReady(): Promise<TaskService | null> {
  return service ?? (await opening)
}

/** Task T101 (UR59): files a person picked or dropped, attached to a task. A file inside
 *  the project or one of its sources is kept as a path and never copied or changed; a file
 *  from anywhere else is copied into the project's `attachments/<task id>/` first. */
export async function attachToTask(
  id: string,
  files: readonly string[],
  vaultPath: string,
  sources: readonly SourceRoot[]
): Promise<Reply<ProjectTask | null>> {
  return withService(async (svc) => {
    const task = svc.get(id)
    if (!task) throw new Error(mainT('tasks.agent.noTask', id))
    const added: TaskAttachment[] = []
    for (const file of files) {
      const info = await stat(file).catch(() => null)
      if (!info?.isFile()) throw new Error(`${mainT('common.notAFile')}: ${path.basename(file)}`)
      const kept = attachmentFor(file, vaultPath, sources)
      if (kept) {
        added.push(kept)
        continue
      }
      const rel = copyTarget(id, file, (candidate) =>
        existsSync(path.join(vaultPath, ...candidate.split('/')))
      )
      const target = path.join(vaultPath, ...rel.split('/'))
      await mkdir(path.dirname(target), { recursive: true })
      // COPYFILE_EXCL: never overwrite a file that appeared between the check and the copy.
      await copyFile(file, target, fsConstants.COPYFILE_EXCL)
      added.push({ source: 'project', path: rel })
    }
    const attachments = mergeAttachments(task.attachments, added)
    return svc.update(id, { attachments }, HUMAN)
  })
}

/** Task T101 (UR59): which attachments of a task point at nothing now — the source was
 *  removed from the project or the file is gone. The card marks them. */
export function missingAttachments(
  task: ProjectTask,
  vaultPath: string,
  sources: readonly SourceRoot[]
): string[] {
  return task.attachments
    .filter((item) => {
      const file = attachmentPath(item, vaultPath, sources)
      return !file || !existsSync(file)
    })
    .map((item) => `${item.source}:${item.path}`)
}
