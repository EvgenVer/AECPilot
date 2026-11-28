// The task service's place in the main process (task T98, decision 0025).
//
// One service per open project: `openWorkbench` starts it with the project and
// replaces it on a switch, the vault watcher hands it the changed paths, and every
// change it makes or sees goes to all windows as `tasks:changed`. The windows (T100,
// T101) and the agent's MCP tools (T99) reach it through `currentWorkbench()`.
//
// In the «server + laptop» mode the service is not started: the files live on the
// server, and decision 0025 turns the board off there (UR63).

import { BrowserWindow, ipcMain } from 'electron'

import { mainT } from '../i18n'

import type { Board, Person } from './people-board'
import { TaskService, type Actor, type TaskPatch, type WorkbenchChange } from './task-service'

let service: TaskService | null = null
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
