// The project's task service (task T98, decision 0025, UR58–UR62).
//
// The only writer of `tasks/`: the board window, the Gantt window and the agent's
// tools (T99) all change tasks through it, never by writing the files themselves.
// That is what keeps two edits from overwriting each other:
//
// - Every change runs in one queue, one after another, and applies its patch to the
//   task as it is at that moment — two windows editing two fields of one card at the
//   same time both land.
// - A file changed outside the program (a person in a text editor, a sync client) is
//   picked up: the vault watcher reports it (`handleExternal`), and before writing a
//   task the service re-reads its file — if it is not what the service last wrote,
//   the outside version is taken first and the patch is applied on top of it.
// - Every change goes to the journal `.aecpilot/workbench-journal.jsonl`: who (a
//   person, the agent with its request, or a change from outside), what it was before
//   and after. The agent's undo «for this request» (T99) and a card's history read it.
//
// Writes are atomic (a temporary file, then a rename), so a reader never sees half a
// task. The service knows nothing of Electron: `index.ts` gives it the vault, the
// labels and a callback that tells the windows.

import { randomUUID } from 'node:crypto'
import { promises as fs } from 'node:fs'
import path from 'node:path'

import { makeId } from '../../shared/vendor/dotpm/types'
import type { TaskPatch, WorkbenchChange } from '../../shared/workbench'
import { taskFileName } from '../../shared/vendor/dotpm/yaml-task'

import { renameWithRetryAsync } from '../atomic-file'
import { isPlanDate } from './plan-pure'
import {
  defaultBoard,
  parseBoard,
  parsePeople,
  serializeBoard,
  serializePeople,
  type Board,
  type Person
} from './people-board'
import {
  isSafeTaskId,
  newProjectTask,
  parseTaskFile,
  serializeTaskFile,
  type ProjectTask,
  type TaskComment
} from './task-file'
import {
  journalKeepFrom,
  planUndo,
  stepKey,
  summarizeRequests,
  type AgentRequestSummary,
  type UndoStep
} from './workbench-undo'

export interface UndoPreview {
  /** Objects the undo would put back. */
  changes: number
  /** Of them, tasks. */
  tasks: number
  /** Tasks it would delete (the request created them). */
  deletes: string[]
  /** Objects someone else changed after the agent. */
  conflicts: { key: string; label: string }[]
}

export type { TaskPatch, WorkbenchChange } from '../../shared/workbench'

export const TASKS_DIR = 'tasks'
export const PEOPLE_FILE = `${TASKS_DIR}/people.yaml`
export const BOARD_FILE = `${TASKS_DIR}/board.yaml`
export const JOURNAL_FILE = '.aecpilot/workbench-journal.jsonl'
/** How many of the agent's requests the journal keeps (and can undo). */
export const JOURNAL_KEEP_REQUESTS = 50

export type Actor =
  | { kind: 'human'; undoOf?: string }
  | { kind: 'agent'; request: string; text?: string; undoOf?: string }
  | { kind: 'external' }

export interface JournalEntry {
  at: string
  actor: Actor['kind']
  request?: string
  /** The start of the person's prompt of that request, for the list of requests. */
  requestText?: string
  /** A line written by undoing that request. */
  undoOf?: string
  kind: 'task' | 'people' | 'board' | 'canvas'
  id?: string
  before: unknown
  after: unknown
}

export interface TaskServiceOptions {
  vaultPath: string
  labels: {
    untitled: string
    newTask: string
    statuses: Record<string, string>
    /** How the undo dialog names the people list, the board and a canvas. */
    undo?: { people: string; board: string; canvas?: string }
  }
  /** Task T106: canvases in the journal — the agent's canvas changes are undone with
   *  the rest of its request. Elements are Excalidraw's; null — the canvas did not exist. */
  canvases?: {
    read: (name: string) => Promise<unknown[] | null>
    /** Puts back what one step changed: `before` and `after` are the step's states. */
    restore: (name: string, before: unknown[] | null, after: unknown[] | null) => Promise<void>
    /** Whether `current` differs from `last` in what the step changed. */
    changed: (
      step: { before: unknown[] | null; after: unknown[] | null },
      last: unknown[] | null,
      current: unknown[] | null
    ) => boolean
  }
  today: () => string
  now?: () => string
  onChange?: (change: WorkbenchChange) => void
}

type Entry = { task: ProjectTask; foreign: Record<string, unknown>; file: string }

export class TaskServiceError extends Error {}

const TASK_TYPES = new Set(['task', 'milestone', 'subtask'])
const STRING_FIELDS = ['title', 'description', 'status', 'priority'] as const
const DATE_FIELDS = ['start', 'due', 'completed'] as const
const LIST_FIELDS = ['assignees', 'tags', 'dependencies'] as const

const isDayOrEmpty = (value: unknown): boolean => value === '' || isPlanDate(value)
const isStringList = (value: unknown): boolean =>
  Array.isArray(value) && value.every((item) => typeof item === 'string')
const isPlainObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

/** Full review 2026-12-02 (H5): the first field of a patch whose value is of the wrong kind,
 *  or null. The agent's MCP arguments arrive unchecked, and one wrong value — a date as
 *  `05.12.2026`, a name instead of a list — lands on disk and breaks the Gantt chart or the
 *  board at every opening. Fields a patch leaves out are not judged. */
export function invalidTaskField(patch: Record<string, unknown>): string | null {
  const has = (key: string): boolean => key in patch && patch[key] !== undefined
  for (const key of STRING_FIELDS) if (has(key) && typeof patch[key] !== 'string') return key
  for (const key of DATE_FIELDS) if (has(key) && !isDayOrEmpty(patch[key])) return key
  for (const key of LIST_FIELDS) if (has(key) && !isStringList(patch[key])) return key
  if (has('type') && !TASK_TYPES.has(patch.type as string)) return 'type'
  if (has('parentId') && patch.parentId !== null && typeof patch.parentId !== 'string') {
    return 'parentId'
  }
  for (const key of ['progress', 'timeEstimate']) {
    const value = patch[key]
    // Review of the H5 fix: null clears the estimate, as it did before the check.
    if (key === 'timeEstimate' && value === null) continue
    if (has(key) && (typeof value !== 'number' || !Number.isFinite(value))) return key
  }
  if (has('archived') && typeof patch.archived !== 'boolean') return 'archived'
  if (has('attachments') && !isAttachmentList(patch.attachments)) return 'attachments'
  if (has('customFields')) {
    const fields = patch.customFields
    if (!isPlainObject(fields) || !keysAreClean(fields)) return 'customFields'
  }
  return null
}

/** Review of the H5 fix: the agent's schema offers attachments; a wrong shape made the
 *  write throw a TypeError instead of a clear refusal. */
function isAttachmentList(value: unknown): boolean {
  return (
    Array.isArray(value) &&
    value.every(
      (item) =>
        isPlainObject(item) &&
        typeof item.source === 'string' &&
        item.source !== '' &&
        typeof item.path === 'string' &&
        item.path !== ''
    )
  )
}

/** A control character in a key breaks the YAML header — at any depth, since the header
 *  writes nested keys raw too (review of the H5 fix). */
function keysAreClean(value: unknown, depth = 0): boolean {
  if (depth > 8) return false
  if (Array.isArray(value)) return value.every((item) => keysAreClean(item, depth + 1))
  if (!isPlainObject(value)) return true
  return Object.entries(value).every(
    // eslint-disable-next-line no-control-regex -- matching control characters is the point
    ([key, item]) => !/[\u0000-\u001f\u007f]/.test(key) && keysAreClean(item, depth + 1)
  )
}

/** A canvas state in the journal: its elements, or null when the canvas was not there. */
function elementsOf(value: unknown): unknown[] | null {
  return Array.isArray(value) ? value : null
}

function clone<T>(value: T): T {
  return value === undefined ? value : (JSON.parse(JSON.stringify(value)) as T)
}

export class TaskService {
  private readonly tasks = new Map<string, Entry>()
  private people: Person[] = []
  private board: Board
  /** Vault-relative path → the content the service last wrote or read there. */
  private readonly known = new Map<string, string>()
  private queue: Promise<unknown> = Promise.resolve()
  private closed = false

  private constructor(private readonly options: TaskServiceOptions) {
    this.board = defaultBoard(options.labels.statuses)
  }

  static async open(options: TaskServiceOptions): Promise<TaskService> {
    const service = new TaskService(options)
    await service.run(() => service.loadAll())
    return service
  }

  // ---- reading ----------------------------------------------------------------

  list(): ProjectTask[] {
    return [...this.tasks.values()].map((entry) => clone(entry.task))
  }

  get(id: string): ProjectTask | null {
    const entry = this.tasks.get(id)
    return entry ? clone(entry.task) : null
  }

  getPeople(): Person[] {
    return clone(this.people)
  }

  getBoard(): Board {
    return clone(this.board)
  }

  // ---- changes ----------------------------------------------------------------

  create(input: TaskPatch & { title?: string }, actor: Actor): Promise<ProjectTask> {
    return this.run(async () => {
      const now = this.now()
      let id = makeId()
      while (this.tasks.has(id)) id = makeId()
      const task = newProjectTask(
        { ...this.sanitize(input), id, createdAt: now, updatedAt: now },
        { title: this.options.labels.newTask, today: this.options.today() }
      )
      if (input.parentId) this.requireTask(input.parentId)
      this.stampCompleted(task, null)
      const file = `${TASKS_DIR}/${this.freeFileName(id, task.title)}`
      task.filePath = file
      await this.writeTask({ task, foreign: {}, file })
      await this.journal(actor, 'task', id, null, task)
      this.emit({ kind: 'tasks', ids: [id] })
      return clone(task)
    })
  }

  update(id: string, patch: TaskPatch, actor: Actor): Promise<ProjectTask> {
    return this.updateMany([id], patch, actor).then(([task]) => task)
  }

  /** One patch on several tasks: every task is checked first (it exists, its file reads,
   *  the parent is no own subtask), then all are written — a refusal changes none. */
  updateMany(ids: readonly string[], patch: TaskPatch, actor: Actor): Promise<ProjectTask[]> {
    return this.run(async () => {
      const clean = this.sanitize(patch)
      const planned: { entry: Entry; before: ProjectTask; task: ProjectTask }[] = []
      for (const id of ids) {
        const entry = await this.fresh(this.requireTask(id))
        this.checkParent(id, clean.parentId)
        const before = clone(entry.task)
        const task: ProjectTask = { ...entry.task, ...clean, updatedAt: this.now() }
        this.stampCompleted(task, before)
        planned.push({ entry, before, task })
      }
      for (const { entry, before, task } of planned) {
        await this.writeTask({ ...entry, task })
        await this.journal(actor, 'task', task.id, before, task)
      }
      this.emit({ kind: 'tasks', ids: planned.map(({ task }) => task.id) })
      return planned.map(({ task }) => clone(task))
    })
  }

  private checkParent(id: string, parentId: string | null | undefined): void {
    if (!parentId) return
    if (parentId === id) throw new TaskServiceError('task cannot be its own parent')
    this.requireTask(parentId)
    // A parent may not be one of the task's own descendants (A → B → A).
    const seen = new Set<string>([id])
    for (let up: string | null = parentId; up;) {
      if (seen.has(up)) throw new TaskServiceError('task cannot be under its own subtask')
      seen.add(up)
      up = this.tasks.get(up)?.task.parentId ?? null
    }
  }

  /** The tasks whose start or due date the agent's `request` has moved so far (UR62:
   *  «перенос сроков больше чем у пяти задач» counts the whole request, not one call). */
  datesMovedIn(request: string): Promise<Set<string>> {
    return this.run(async () => {
      const moved = new Set<string>()
      for (const entry of await this.readJournal()) {
        if (entry.kind !== 'task' || !entry.id || entry.actor !== 'agent') continue
        if (entry.request !== request || entry.undoOf) continue
        const before = (entry.before ?? {}) as Partial<ProjectTask>
        const after = (entry.after ?? {}) as Partial<ProjectTask>
        if (
          entry.before &&
          entry.after &&
          (before.start !== after.start || before.due !== after.due)
        ) {
          moved.add(entry.id)
        }
      }
      return moved
    })
  }

  addComment(id: string, comment: Omit<TaskComment, 'at'>, actor: Actor): Promise<ProjectTask> {
    return this.run(async () => {
      const entry = await this.fresh(this.requireTask(id))
      const text = comment.text.trim()
      if (!text) throw new TaskServiceError('empty comment')
      const before = clone(entry.task)
      const task: ProjectTask = {
        ...entry.task,
        comments: [
          ...entry.task.comments,
          { author: comment.author.trim() || '—', at: this.now(), text }
        ],
        updatedAt: this.now()
      }
      await this.writeTask({ ...entry, task })
      await this.journal(actor, 'task', id, before, task)
      this.emit({ kind: 'tasks', ids: [id] })
      return clone(task)
    })
  }

  /** Task T105 (UR61): marks a comment — found by its author and time — settled or not. */
  resolveComment(
    id: string,
    comment: { author: string; at: string },
    resolved: boolean,
    actor: Actor
  ): Promise<ProjectTask> {
    return this.run(async () => {
      const entry = await this.fresh(this.requireTask(id))
      const index = entry.task.comments.findIndex(
        (one) => one.at === comment.at && one.author === comment.author
      )
      if (index < 0) throw new TaskServiceError(`no such comment on task ${id}`)
      const before = clone(entry.task)
      const comments = entry.task.comments.map((one, i) => {
        if (i !== index) return one
        const rest = { ...one }
        delete rest.resolved
        return resolved ? { ...rest, resolved: true } : rest
      })
      const task: ProjectTask = { ...entry.task, comments, updatedAt: this.now() }
      await this.writeTask({ ...entry, task })
      await this.journal(actor, 'task', id, before, task)
      this.emit({ kind: 'tasks', ids: [id] })
      return clone(task)
    })
  }

  remove(id: string, actor: Actor): Promise<void> {
    return this.run(async () => {
      const ids = await this.removeNow(id, actor)
      this.emit({ kind: 'tasks', ids })
    })
  }

  setPeople(people: readonly Person[], actor: Actor): Promise<Person[]> {
    return this.run(async () => {
      const next = await this.setPeopleNow(people, actor)
      this.emit({ kind: 'people' })
      return clone(next)
    })
  }

  setBoard(board: Board, actor: Actor): Promise<Board> {
    return this.run(async () => {
      const next = await this.setBoardNow(board, actor)
      this.emit({ kind: 'board' })
      return clone(next)
    })
  }

  // ---- the agent's requests (T99) ----------------------------------------------

  /** The agent's requests that changed something, newest first. */
  /** Task T106: a canvas change by the agent, journaled for its request's undo. The
   *  canvas file is already written; this only records it. */
  journalCanvas(
    name: string,
    before: unknown[] | null,
    after: unknown[] | null,
    actor: Actor
  ): Promise<void> {
    return this.run(() => this.journal(actor, 'canvas', name, before, after))
  }

  agentRequests(limit: number): Promise<AgentRequestSummary[]> {
    return this.run(async () =>
      summarizeRequests(await this.readJournal(), limit, this.undoLabels())
    )
  }

  /** What undoing `request` would do, for the person's yes: every object it would put
   *  back, the tasks it would delete (the request created them), and the objects
   *  someone else changed after the agent — conflicts, each by its key and a name a
   *  person can read. Files edited outside and not yet reported are read first. */
  planUndo(request: string): Promise<UndoPreview> {
    return this.run(async () => this.preview(await this.freshPlan(request)))
  }

  /** Puts every object `request` changed back to its state before the request. A
   *  conflict is overwritten only when its key is in `overwrite` — the ones the person
   *  agreed to; any other, including one that appeared after the question, stays as it
   *  is and is named in `kept`. The undo's own lines carry `undoOf`, so undoing the
   *  same request again finds nothing left. */
  undoAgentRequest(
    request: string,
    actor: Actor,
    options: { overwrite: readonly string[] }
  ): Promise<{ restored: string[]; kept: string[] }> {
    return this.run(async () => {
      const steps = await this.freshPlan(request)
      const undoActor: Actor =
        actor.kind === 'agent'
          ? { ...actor, undoOf: request }
          : actor.kind === 'human'
            ? { kind: 'human', undoOf: request }
            : actor
      const allowed = new Set(options.overwrite)
      const restored: string[] = []
      const kept: string[] = []
      const ids: string[] = []
      const parents = new Map<string, string>()
      let people = false
      let board = false
      // Missing tasks first, so a parent the request deleted is back before its child.
      const order = [...steps].sort((a, b) => Number(!!b.before) - Number(!!a.before))
      for (const step of order) {
        if (step.conflict && !allowed.has(stepKey(step))) {
          kept.push(step.label)
          continue
        }
        const actor = undoActor
        if (step.kind === 'people') {
          await this.setPeopleNow(
            Array.isArray(step.before) ? (step.before as Person[]) : [],
            actor
          )
          people = true
        } else if (step.kind === 'board') {
          const fallback = defaultBoard(this.options.labels.statuses)
          await this.setBoardNow((step.before as Board | null) ?? fallback, actor)
          board = true
        } else if (step.kind === 'canvas' && step.id && this.options.canvases) {
          const current = await this.options.canvases.read(step.id)
          await this.options.canvases.restore(
            step.id,
            elementsOf(step.before),
            elementsOf(step.after)
          )
          const now = await this.options.canvases.read(step.id)
          await this.journal(actor, 'canvas', step.id, current, now)
        } else if (step.id) {
          const before = step.before as ProjectTask | null
          if (before?.parentId) parents.set(step.id, before.parentId)
          ids.push(...(await this.restoreTaskNow(step.id, before, actor)))
        }
        restored.push(step.label)
      }
      // A parent restored after its child: link them again.
      for (const [id, parentId] of parents) {
        const entry = this.tasks.get(id)
        if (!entry || entry.task.parentId === parentId || !this.tasks.has(parentId)) continue
        const before = clone(entry.task)
        const task = { ...entry.task, parentId, updatedAt: this.now() }
        await this.writeTask({ ...entry, task })
        await this.journal(undoActor, 'task', id, before, task)
      }
      if (ids.length) this.emit({ kind: 'tasks', ids: [...new Set(ids)] })
      if (people) this.emit({ kind: 'people' })
      if (board) this.emit({ kind: 'board' })
      return { restored, kept }
    })
  }

  /** The vault watcher's report (vault-relative paths with `/`). Files the service
   *  wrote itself come back as the same content and are ignored. */
  handleExternal(paths: readonly string[]): Promise<void> {
    const ours = paths.filter((rel) => rel === TASKS_DIR || rel.startsWith(`${TASKS_DIR}/`))
    if (ours.length === 0) return Promise.resolve()
    return this.run(async () => {
      const changed: string[] = []
      let people = false
      let board = false
      // A folder event (rename of the folder, a burst the OS collapsed) — re-read all.
      const rels = ours.some((rel) => rel === TASKS_DIR || !rel.includes('.'))
        ? await this.listTaskFiles()
        : ours
      for (const rel of new Set(rels)) {
        if (rel === PEOPLE_FILE) people = (await this.reloadPeople()) || people
        else if (rel === BOARD_FILE) board = (await this.reloadBoard()) || board
        else if (this.isTaskFile(rel)) changed.push(...(await this.reloadTask(rel)))
      }
      if (rels !== ours) changed.push(...(await this.dropMissing()))
      if (changed.length) this.emit({ kind: 'tasks', ids: [...new Set(changed)] })
      if (people) this.emit({ kind: 'people' })
      if (board) this.emit({ kind: 'board' })
    })
  }

  /** Runs `job` on this service, or — once it is closed (the person opened another
   *  project) — on a short-lived service of the same project, so a late result still
   *  lands in its own project's files (review T107). */
  async withOpen<T>(job: (service: TaskService) => Promise<T>): Promise<T> {
    if (!this.closed) return job(this)
    const again = await TaskService.open({ ...this.options, onChange: undefined })
    try {
      return await job(again)
    } finally {
      await again.close()
    }
  }

  /** Waits for the queued changes; after it the service takes no more. */
  async close(): Promise<void> {
    this.closed = true
    await this.queue.catch(() => undefined)
  }

  // ---- inside -----------------------------------------------------------------

  /** Deletes a task inside the queue; returns the ids that changed. */
  private async removeNow(id: string, actor: Actor): Promise<string[]> {
    const entry = await this.fresh(this.requireTask(id))
    // Children keep living as top-level tasks: deleting a parent must not take
    // a subtree with it without asking (the agent's tool asks first — T99).
    const children = [...this.tasks.values()].filter((other) => other.task.parentId === id)
    for (const child of children) {
      const before = clone(child.task)
      const task = { ...child.task, parentId: null, updatedAt: this.now() }
      await this.writeTask({ ...child, task })
      await this.journal(actor, 'task', task.id, before, task)
    }
    await fs.rm(this.abs(entry.file), { force: true })
    this.known.delete(entry.file)
    this.tasks.delete(id)
    await this.journal(actor, 'task', id, entry.task, null)
    return [id, ...children.map((child) => child.task.id)]
  }

  private async setPeopleNow(people: readonly Person[], actor: Actor): Promise<Person[]> {
    const before = this.people
    const next = parsePeople(serializePeople(people))
    await this.writeFile(PEOPLE_FILE, serializePeople(next))
    this.people = next
    await this.journal(actor, 'people', undefined, before, next)
    return next
  }

  private async setBoardNow(board: Board, actor: Actor): Promise<Board> {
    const before = this.board
    const fallback = defaultBoard(this.options.labels.statuses)
    const next = parseBoard(serializeBoard(board), fallback)
    await this.writeFile(BOARD_FILE, serializeBoard(next))
    this.board = next
    await this.journal(actor, 'board', undefined, before, next)
    return next
  }

  /** A task back to `before` (null: it did not exist). A deleted task returns to its
   *  old file when that name is free. Returns the ids that changed. */
  private async restoreTaskNow(
    id: string,
    before: ProjectTask | null,
    actor: Actor
  ): Promise<string[]> {
    const current = this.tasks.get(id)
    if (!before) return current ? this.removeNow(id, actor) : []
    // L15: the id comes from the journal file, which anyone with the folder can edit.
    if (!isSafeTaskId(id) || before.id !== id) return []
    if (current) {
      const entry = await this.fresh(current)
      const task: ProjectTask = { ...clone(before), filePath: entry.file, updatedAt: this.now() }
      await this.writeTask({ ...entry, task })
      await this.journal(actor, 'task', id, entry.task, task)
      return [id]
    }
    const taken = new Set([...this.tasks.values()].map((entry) => entry.file))
    const old = before.filePath
    const file =
      old && this.isTaskFile(old) && !taken.has(old) && (await this.read(old)) === null
        ? old
        : `${TASKS_DIR}/${this.freeFileName(id, before.title)}`
    const parentId = before.parentId && this.tasks.has(before.parentId) ? before.parentId : null
    const task: ProjectTask = { ...clone(before), parentId, filePath: file, updatedAt: this.now() }
    await this.writeTask({ task, foreign: {}, file })
    await this.journal(actor, 'task', id, null, task)
    return [id]
  }

  /** The undo plan after reading every touched file again: an outside edit the watcher
   *  has not reported yet is journaled first, so it counts as a conflict. */
  private async freshPlan(request: string): Promise<UndoStep[]> {
    const first = planUndo(await this.readJournal(), request, this.undoLabels())
    for (const step of first) {
      if (step.kind === 'people') await this.reloadPeopleJournaled()
      else if (step.kind === 'board') await this.reloadBoardJournaled()
      else if (step.kind === 'canvas') await this.canvasJournaled(step)
      else if (step.id && this.tasks.has(step.id)) await this.fresh(this.tasks.get(step.id)!)
    }
    return planUndo(await this.readJournal(), request, this.undoLabels())
  }

  private preview(steps: readonly UndoStep[]): UndoPreview {
    const tasks = steps.filter((step) => step.kind === 'task')
    return {
      changes: steps.length,
      tasks: tasks.length,
      deletes: [
        ...tasks
          .filter((step) => step.before === null && step.id && this.tasks.has(step.id))
          .map((step) => step.label),
        // Task T106: a canvas the request created goes away with its undo.
        ...steps
          .filter((step) => step.kind === 'canvas' && step.before === null)
          .map((step) => step.label)
      ],
      conflicts: steps
        .filter((step) => step.conflict)
        .map((step) => ({ key: stepKey(step), label: step.label }))
    }
  }

  /** A canvas the person (or anyone) changed after the agent's last change of it: the
   *  change is journaled as an outside one, so the undo sees a conflict. Canvas saves of
   *  a window are not journaled one by one; this compares the file with the agent's
   *  last state instead. */
  private async canvasJournaled(step: UndoStep): Promise<void> {
    const canvases = this.options.canvases
    if (!canvases || !step.id) return
    const current = await canvases.read(step.id)
    // The state the journal knows last, so one outside change is journaled once.
    const last = (await this.readJournal())
      .filter((entry) => entry.kind === 'canvas' && entry.id === step.id)
      .at(-1)
    const known = last ? elementsOf(last.after) : elementsOf(step.after)
    const pair = { before: elementsOf(step.before), after: elementsOf(step.after) }
    if (!canvases.changed(pair, known, current)) return
    await this.journal({ kind: 'external' }, 'canvas', step.id, known, current)
  }

  private async reloadPeopleJournaled(): Promise<void> {
    const before = this.people
    if (await this.reloadPeople()) {
      await this.journal({ kind: 'external' }, 'people', undefined, before, this.people)
    }
  }

  private async reloadBoardJournaled(): Promise<void> {
    const before = this.board
    if (await this.reloadBoard()) {
      await this.journal({ kind: 'external' }, 'board', undefined, before, this.board)
    }
  }

  private undoLabels(): { people: string; board: string; canvas?: string } {
    return this.options.labels.undo ?? { people: 'people', board: 'board', canvas: 'canvas %s' }
  }

  private async readJournal(): Promise<JournalEntry[]> {
    const content = await this.read(JOURNAL_FILE)
    if (!content) return []
    const entries: JournalEntry[] = []
    for (const line of content.split('\n')) {
      if (!line.trim()) continue
      try {
        entries.push(JSON.parse(line) as JournalEntry)
      } catch {
        // A line cut by a crash mid-append: the rest of the journal still counts.
      }
    }
    return entries
  }

  private run<T>(job: () => Promise<T>): Promise<T> {
    if (this.closed) return Promise.reject(new TaskServiceError('task service is closed'))
    const result = this.queue.then(job, job)
    this.queue = result.catch(() => undefined)
    return result
  }

  private now(): string {
    return this.options.now?.() ?? new Date().toISOString()
  }

  private emit(change: WorkbenchChange): void {
    this.options.onChange?.(change)
  }

  /** The absolute path of a project-relative file; never outside the project (stage 5
   *  security review: file names are built from ids read from disk and the journal). */
  private abs(rel: string): string {
    const root = path.resolve(this.options.vaultPath)
    const target = path.resolve(root, ...rel.split('/'))
    const inside = path.relative(root, target)
    if (!inside || inside.startsWith('..') || path.isAbsolute(inside)) {
      throw new TaskServiceError(`outside the project: ${rel}`)
    }
    return target
  }

  private isTaskFile(rel: string): boolean {
    // Full review 2026-12-02 (L15): `tasks/a\..\..\notes\x.md` is two parts by `/` and
    // lands outside `tasks/` on Windows; a backslash or a colon is never in our names.
    if (/[\\:]/.test(rel)) return false
    const parts = rel.split('/')
    return (
      parts.length === 2 &&
      parts[0] === TASKS_DIR &&
      parts[1].toLowerCase().endsWith('.md') &&
      !parts[1].startsWith('.')
    )
  }

  private requireTask(id: string): Entry {
    const entry = this.tasks.get(id)
    if (!entry) throw new TaskServiceError(`no task ${id}`)
    return entry
  }

  /** A patch from a window or the agent, cut to the fields it may change. */
  private sanitize(patch: TaskPatch): TaskPatch {
    const clean: Record<string, unknown> = { ...patch }
    for (const key of ['id', 'filePath', 'createdAt', 'updatedAt', 'comments', 'subtasks']) {
      delete clean[key]
    }
    const invalid = invalidTaskField(clean)
    if (invalid) throw new TaskServiceError(`invalid value for the task field "${invalid}"`)
    if (typeof clean.title === 'string') {
      // Control characters too (review T107): one in a title broke the file's name and YAML.
      clean.title =
        // eslint-disable-next-line no-control-regex -- control characters are what it removes
        clean.title.replace(/[\s\u0000-\u001f\u007f]+/g, ' ').trim() || this.options.labels.untitled
    }
    if (typeof clean.progress === 'number') {
      clean.progress = Math.min(100, Math.max(0, Math.round(clean.progress)))
    }
    // null clears the estimate: the task holds no estimate, as one read back from its file.
    if (clean.timeEstimate === null) clean.timeEstimate = undefined
    return clean as TaskPatch
  }

  /** dotpm's rule: entering a complete status stamps the day, leaving it clears it. */
  private stampCompleted(task: ProjectTask, before: ProjectTask | null): void {
    const complete = this.board.columns.find((column) => column.id === task.status)?.complete
    if (complete && !task.completed) task.completed = this.options.today()
    if (!complete && before && task.status !== before.status) task.completed = ''
  }

  private freeFileName(id: string, title: string): string {
    return taskFileName(id, title)
  }

  /** The entry as it is on disk now: a file changed outside since the service last
   *  touched it is taken first, so a patch lands on the person's version. */
  private async fresh(entry: Entry): Promise<Entry> {
    let content: string
    try {
      content = await fs.readFile(this.abs(entry.file), 'utf8')
    } catch {
      return entry
    }
    if (content === this.known.get(entry.file)) return entry
    const parsed = parseTaskFile(content, entry.file, this.options.labels.untitled)
    // The person's edit that does not read (a YAML slip, another id) is theirs to fix:
    // writing our version over it would lose their whole edit (review T107).
    if (!parsed || parsed.task.id !== entry.task.id) {
      throw new TaskServiceError(
        `the file ${entry.file} was changed outside and cannot be read; fix it first`
      )
    }
    const next = { task: parsed.task, foreign: parsed.foreign, file: entry.file }
    this.known.set(entry.file, content)
    await this.journal({ kind: 'external' }, 'task', entry.task.id, entry.task, parsed.task)
    this.tasks.set(entry.task.id, next)
    return next
  }

  private async writeFile(rel: string, content: string): Promise<void> {
    const target = this.abs(rel)
    await fs.mkdir(path.dirname(target), { recursive: true })
    const temp = path.join(path.dirname(target), `.${path.basename(target)}.${randomUUID()}.tmp`)
    await fs.writeFile(temp, content, 'utf8')
    try {
      await renameWithRetryAsync(temp, target)
    } catch (error) {
      await fs.rm(temp, { force: true })
      throw error
    }
    this.known.set(rel, content)
  }

  private async writeTask(entry: Entry): Promise<void> {
    await this.writeFile(entry.file, serializeTaskFile(entry.task, entry.foreign))
    this.tasks.set(entry.task.id, entry)
  }

  /** The journal keeps the agent's last requests only (review T107): it lives in the
   *  project folder, holds whole tasks and canvases and the start of each prompt, and is
   *  read whole for every undo. Run when the project opens. */
  private async compactJournal(): Promise<void> {
    const entries = await this.readJournal()
    const from = journalKeepFrom(entries, JOURNAL_KEEP_REQUESTS)
    if (from === 0) return
    const rest = entries.slice(from).map((entry) => `${JSON.stringify(entry)}\n`)
    await this.writeFile(JOURNAL_FILE, rest.join(''))
  }

  private async journal(
    actor: Actor,
    kind: JournalEntry['kind'],
    id: string | undefined,
    before: unknown,
    after: unknown
  ): Promise<void> {
    const entry: JournalEntry = {
      at: this.now(),
      actor: actor.kind,
      ...(actor.kind === 'agent'
        ? {
            request: actor.request,
            ...(actor.text ? { requestText: actor.text } : {}),
            ...(actor.undoOf ? { undoOf: actor.undoOf } : {})
          }
        : actor.kind === 'human' && actor.undoOf
          ? { undoOf: actor.undoOf }
          : {}),
      kind,
      ...(id ? { id } : {}),
      before: before ?? null,
      after: after ?? null
    }
    const file = this.abs(JOURNAL_FILE)
    await fs.mkdir(path.dirname(file), { recursive: true })
    await fs.appendFile(file, `${JSON.stringify(entry)}\n`, 'utf8')
  }

  private async listTaskFiles(): Promise<string[]> {
    let names: string[]
    try {
      names = await fs.readdir(this.abs(TASKS_DIR))
    } catch {
      return []
    }
    return names.map((name) => `${TASKS_DIR}/${name}`)
  }

  private async read(rel: string): Promise<string | null> {
    try {
      return await fs.readFile(this.abs(rel), 'utf8')
    } catch {
      return null
    }
  }

  private async loadAll(): Promise<void> {
    // A line cut by a crash mid-append has no newline: the next append would glue itself
    // to it and be lost too.
    const journal = await this.read(JOURNAL_FILE)
    if (journal && !journal.endsWith('\n')) {
      await fs.appendFile(this.abs(JOURNAL_FILE), '\n', 'utf8')
    }
    await this.compactJournal()
    await this.reloadBoard()
    await this.reloadPeople()
    for (const rel of await this.listTaskFiles()) {
      if (this.isTaskFile(rel)) await this.reloadTask(rel, false)
    }
  }

  private async reloadPeople(): Promise<boolean> {
    const content = await this.read(PEOPLE_FILE)
    if (content !== null && content === this.known.get(PEOPLE_FILE)) return false
    const before = this.people
    this.people = content === null ? [] : parsePeople(content)
    if (content === null) this.known.delete(PEOPLE_FILE)
    else this.known.set(PEOPLE_FILE, content)
    return JSON.stringify(before) !== JSON.stringify(this.people)
  }

  private async reloadBoard(): Promise<boolean> {
    const content = await this.read(BOARD_FILE)
    if (content !== null && content === this.known.get(BOARD_FILE)) return false
    const before = this.board
    const fallback = defaultBoard(this.options.labels.statuses)
    this.board = content === null ? fallback : parseBoard(content, fallback)
    if (content === null) this.known.delete(BOARD_FILE)
    else this.known.set(BOARD_FILE, content)
    return JSON.stringify(before) !== JSON.stringify(this.board)
  }

  /** One task file re-read; returns the ids that changed. */
  private async reloadTask(rel: string, journal = true): Promise<string[]> {
    const content = await this.read(rel)
    const holder = [...this.tasks.values()].find((entry) => entry.file === rel)
    if (content === null) {
      if (!holder) return []
      // Renamed outside, not deleted: the same task under another name in `tasks/`
      // (review T107) — follow it instead of dropping the task from the board.
      const moved = await this.otherFileOf(holder.task.id, rel)
      if (moved) return this.adopt(holder, moved, journal)
      this.tasks.delete(holder.task.id)
      this.known.delete(rel)
      if (journal)
        await this.journal({ kind: 'external' }, 'task', holder.task.id, holder.task, null)
      return [holder.task.id]
    }
    if (content === this.known.get(rel)) return []
    const parsed = parseTaskFile(content, rel, this.options.labels.untitled)
    // A file that is not a readable task stays as it is; the task it held (if any)
    // keeps its last good state rather than vanishing from the board.
    if (!parsed) return []
    const clash = this.tasks.get(parsed.task.id)
    if (clash && clash.file !== rel) {
      // The old file still there: a copy of another task's file, left alone. Gone: the
      // task was renamed outside, and its new name is followed (review T107).
      if ((await this.read(clash.file)) !== null) return []
      return this.adopt(clash, rel, journal)
    }
    this.known.set(rel, content)
    if (holder && holder.task.id !== parsed.task.id) this.tasks.delete(holder.task.id)
    this.tasks.set(parsed.task.id, { task: parsed.task, foreign: parsed.foreign, file: rel })
    if (journal) {
      await this.journal(
        { kind: 'external' },
        'task',
        parsed.task.id,
        holder?.task ?? null,
        parsed.task
      )
    }
    return holder && holder.task.id !== parsed.task.id
      ? [holder.task.id, parsed.task.id]
      : [parsed.task.id]
  }

  /** Another file of `tasks/` that holds task `id`, other than `except`. */
  private async otherFileOf(id: string, except: string): Promise<string | null> {
    const taken = new Set([...this.tasks.values()].map((entry) => entry.file))
    for (const rel of await this.listTaskFiles()) {
      if (rel === except || taken.has(rel) || !this.isTaskFile(rel)) continue
      const content = await this.read(rel)
      if (content === null) continue
      const parsed = parseTaskFile(content, rel, this.options.labels.untitled)
      if (parsed?.task.id === id) return rel
    }
    return null
  }

  /** The task `entry` now lives in `rel` (renamed outside): read it from there. */
  private async adopt(entry: Entry, rel: string, journal: boolean): Promise<string[]> {
    const content = await this.read(rel)
    const parsed =
      content === null ? null : parseTaskFile(content, rel, this.options.labels.untitled)
    if (!content || !parsed || parsed.task.id !== entry.task.id) return []
    this.known.delete(entry.file)
    this.known.set(rel, content)
    this.tasks.set(parsed.task.id, { task: parsed.task, foreign: parsed.foreign, file: rel })
    if (journal) {
      await this.journal({ kind: 'external' }, 'task', parsed.task.id, entry.task, parsed.task)
    }
    return [parsed.task.id]
  }

  /** After a full re-read: tasks whose files are gone. */
  private async dropMissing(): Promise<string[]> {
    const gone: string[] = []
    for (const entry of [...this.tasks.values()]) {
      if ((await this.read(entry.file)) === null) {
        const moved = await this.otherFileOf(entry.task.id, entry.file)
        if (moved) {
          gone.push(...(await this.adopt(entry, moved, true)))
          continue
        }
        this.tasks.delete(entry.task.id)
        this.known.delete(entry.file)
        await this.journal({ kind: 'external' }, 'task', entry.task.id, entry.task, null)
        gone.push(entry.task.id)
      }
    }
    return gone
  }
}
