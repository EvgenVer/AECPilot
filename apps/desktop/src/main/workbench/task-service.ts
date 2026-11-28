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
  newProjectTask,
  parseTaskFile,
  serializeTaskFile,
  type ProjectTask,
  type TaskComment
} from './task-file'

export type { TaskPatch, WorkbenchChange } from '../../shared/workbench'

export const TASKS_DIR = 'tasks'
export const PEOPLE_FILE = `${TASKS_DIR}/people.yaml`
export const BOARD_FILE = `${TASKS_DIR}/board.yaml`
export const JOURNAL_FILE = '.aecpilot/workbench-journal.jsonl'

export type Actor = { kind: 'human' } | { kind: 'agent'; request: string } | { kind: 'external' }

export interface JournalEntry {
  at: string
  actor: Actor['kind']
  request?: string
  kind: 'task' | 'people' | 'board'
  id?: string
  before: unknown
  after: unknown
}

export interface TaskServiceOptions {
  vaultPath: string
  labels: { untitled: string; newTask: string; statuses: Record<string, string> }
  today: () => string
  now?: () => string
  onChange?: (change: WorkbenchChange) => void
}

type Entry = { task: ProjectTask; foreign: Record<string, unknown>; file: string }

export class TaskServiceError extends Error {}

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
    return this.run(async () => {
      const entry = await this.fresh(this.requireTask(id))
      const before = clone(entry.task)
      const clean = this.sanitize(patch)
      if (clean.parentId) {
        if (clean.parentId === id) throw new TaskServiceError('task cannot be its own parent')
        this.requireTask(clean.parentId)
      }
      const task: ProjectTask = { ...entry.task, ...clean, updatedAt: this.now() }
      this.stampCompleted(task, before)
      await this.writeTask({ ...entry, task })
      await this.journal(actor, 'task', id, before, task)
      this.emit({ kind: 'tasks', ids: [id] })
      return clone(task)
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

  remove(id: string, actor: Actor): Promise<void> {
    return this.run(async () => {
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
      this.emit({ kind: 'tasks', ids: [id, ...children.map((child) => child.task.id)] })
    })
  }

  setPeople(people: readonly Person[], actor: Actor): Promise<Person[]> {
    return this.run(async () => {
      const before = this.people
      const next = parsePeople(serializePeople(people))
      await this.writeFile(PEOPLE_FILE, serializePeople(next))
      this.people = next
      await this.journal(actor, 'people', undefined, before, next)
      this.emit({ kind: 'people' })
      return clone(next)
    })
  }

  setBoard(board: Board, actor: Actor): Promise<Board> {
    return this.run(async () => {
      const before = this.board
      const fallback = defaultBoard(this.options.labels.statuses)
      const next = parseBoard(serializeBoard(board), fallback)
      await this.writeFile(BOARD_FILE, serializeBoard(next))
      this.board = next
      await this.journal(actor, 'board', undefined, before, next)
      this.emit({ kind: 'board' })
      return clone(next)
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

  /** Waits for the queued changes; after it the service takes no more. */
  async close(): Promise<void> {
    this.closed = true
    await this.queue.catch(() => undefined)
  }

  // ---- inside -----------------------------------------------------------------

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

  private abs(rel: string): string {
    return path.join(this.options.vaultPath, ...rel.split('/'))
  }

  private isTaskFile(rel: string): boolean {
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
    if (typeof clean.title === 'string') {
      clean.title = clean.title.replace(/\s+/g, ' ').trim() || this.options.labels.untitled
    }
    if (typeof clean.progress === 'number') {
      clean.progress = Math.min(100, Math.max(0, Math.round(clean.progress)))
    }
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
    if (!parsed || parsed.task.id !== entry.task.id) return entry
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
      await fs.rename(temp, target)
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
      ...(actor.kind === 'agent' ? { request: actor.request } : {}),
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
    if (clash && clash.file !== rel) return [] // a copy of another task's file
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

  /** After a full re-read: tasks whose files are gone. */
  private async dropMissing(): Promise<string[]> {
    const gone: string[] = []
    for (const entry of [...this.tasks.values()]) {
      if ((await this.read(entry.file)) === null) {
        this.tasks.delete(entry.task.id)
        this.known.delete(entry.file)
        await this.journal({ kind: 'external' }, 'task', entry.task.id, entry.task, null)
        gone.push(entry.task.id)
      }
    }
    return gone
  }
}
