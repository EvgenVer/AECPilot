// Список проектов в боковой панели (задача T125, SPEC UR68) — это НАШИ проекты.
//
// Строки рисует их панель по проектам ядра: на папку каждого нашего проекта заведён
// проект ядра (`session-scope.ts`). Здесь — то, что строка делает: щелчок по проекту,
// который не открыт, открывает его (`project:open`), переименование меняет имя в
// `project.json`, «Убрать из списка» забывает папку, не трогая её. Второго понятия
// «проект» — активный проект ядра, вторая папка — у нас нет.
//
// Диалог создания и обновление запросов React живут в хуке `useProjectActions`;
// `ProjectActionsHost` отдаёт его функции сюда, чтобы их могли позвать меню и палитра
// донора, которые нашими компонентами не являются.

import { atom } from 'nanostores'

import type { OpenProject } from '../../../../shared/ipc'
import { requestFreshSession } from '../../donor/store/profile'
import { notify } from '../../donor/store/notifications'

/** Что строке нужно знать о проекте ядра. */
export interface ProjectRow {
  folders?: readonly string[]
  path?: null | string
}

export interface ProjectActions {
  create: () => void
  /** `true` — проект открыт; `false` — отказ уже показан или открыт диалог создания. */
  open: (vaultPath: string) => Promise<boolean>
  pickAndOpen: () => Promise<boolean>
}

/** Открытый проект: ведёт `followOpenProjectSessions`. */
export const $openProject = atom<null | OpenProject>(null)

let actions: null | ProjectActions = null

export function provideProjectActions(next: ProjectActions): () => void {
  actions = next
  return () => {
    if (actions === next) actions = null
  }
}

/** Одна папка — независимо от направления косых черт, хвостовой черты и, у
 *  пути с буквой диска, регистра. */
export function folderKey(path: string): string {
  const slashed = path.trim().replace(/\\/g, '/').replace(/\/+$/, '')
  return /^[a-zA-Z]:/.test(slashed) ? slashed.toLowerCase() : slashed
}

/** Строка — открытый проект? */
export function isOpenProjectRow(row: ProjectRow, open: null | OpenProject): boolean {
  if (!open) return false
  const key = folderKey(open.vaultPath)
  return [row.path, ...(row.folders ?? [])].some((path) => path && folderKey(path) === key)
}

/** Развёрнута бывает только строка открытого проекта (UR46: сеансы — по открытому
 *  проекту), и сама по себе она развёрнута. */
export function projectRowExpanded(
  row: ProjectRow,
  open: null | OpenProject,
  expanded: boolean | undefined
): boolean {
  return isOpenProjectRow(row, open) && (expanded ?? true)
}

/** Открыть проект строки; `newChat` — и начать в нём чат. Смена проекта начинает чат
 *  сама, кроме случая, когда на экране наша страница, — поэтому просим явно. */
export async function openProjectRow(
  row: ProjectRow,
  options: { newChat?: boolean } = {}
): Promise<boolean> {
  if (!row.path || !actions) return false
  const opened = await actions.open(row.path)
  if (opened && options.newChat) requestFreshSession()
  return opened
}

export function createProjectDialog(): void {
  actions?.create()
}

/** «Открыть папку»: диалог выбора или уже названная папка. */
export async function openProjectFolder(path?: string): Promise<void> {
  if (path?.trim()) await actions?.open(path.trim())
  else await actions?.pickAndOpen()
}

export async function renameProjectRow(row: ProjectRow, name: string): Promise<boolean> {
  if (!row.path) return false
  return accepted(await window.aecpilot.renameProject(row.path, name))
}

export async function forgetProjectRow(row: ProjectRow): Promise<boolean> {
  return row.path ? accepted(await window.aecpilot.forgetProject(row.path)) : true
}

function accepted(result: { ok: true } | { error: string; ok: false }): boolean {
  if (!result.ok) notify({ kind: 'error', message: result.error })
  return result.ok
}
