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

import { mainT } from '../i18n'

import { currentAgentRequest } from './agent-request'
import { startWorkbenchMcp, type WorkbenchMcp } from './mcp-server'
import type { Board, Person } from './people-board'
import { TaskService, type Actor, type TaskPatch, type WorkbenchChange } from './task-service'

let service: TaskService | null = null
let agentServer: Promise<WorkbenchMcp | null> | null = null
let opening: Promise<TaskService | null> = Promise.resolve(null)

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
  opening = (async () => {
    await previous?.close()
    if (!vaultPath) return null
    try {
      service = await TaskService.open({
        vaultPath,
        labels: {
          untitled: mainT('tasks.untitled'),
          newTask: mainT('tasks.newTask'),
          undo: { people: mainT('tasks.undo.people'), board: mainT('tasks.undo.board') },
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
        onChange: broadcast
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
  const ctx = {
    service: () => service,
    request: () => currentAgentRequest(),
    confirm: askPerson
  }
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
    withService((svc) => ({ tasks: svc.list(), people: svc.getPeople(), board: svc.getBoard() }))
  )
  ipcMain.handle('tasks:create', (_event, input: unknown) =>
    withService((svc) => svc.create(patchOf(input), HUMAN))
  )
  ipcMain.handle('tasks:update', (_event, id: unknown, patch: unknown) =>
    withService((svc) => svc.update(text(id), patchOf(patch), HUMAN))
  )
  ipcMain.handle('tasks:remove', (_event, id: unknown) =>
    withService((svc) => svc.remove(text(id), HUMAN))
  )
  ipcMain.handle('tasks:comment', (_event, id: unknown, author: unknown, body: unknown) =>
    withService((svc) =>
      svc.addComment(text(id), { author: text(author), text: text(body) }, HUMAN)
    )
  )
  ipcMain.handle('tasks:set-people', (_event, people: unknown) =>
    withService((svc) => svc.setPeople(Array.isArray(people) ? (people as Person[]) : [], HUMAN))
  )
  ipcMain.handle('tasks:set-board', (_event, board: unknown) =>
    withService((svc) => svc.setBoard((board ?? { columns: [] }) as Board, HUMAN))
  )
}
