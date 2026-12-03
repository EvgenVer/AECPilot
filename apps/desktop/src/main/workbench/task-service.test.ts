// The task service on a temporary folder (task T98): one writer, nothing lost.

import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync
} from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'

import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import {
  JOURNAL_FILE,
  JOURNAL_KEEP_REQUESTS,
  TaskService,
  TaskServiceError,
  type JournalEntry,
  type WorkbenchChange
} from './task-service'

const HUMAN = { kind: 'human' } as const
const AGENT = { kind: 'agent', request: 'req-1' } as const

let vault: string
let changes: WorkbenchChange[]

function open(): Promise<TaskService> {
  return TaskService.open({
    vaultPath: vault,
    labels: { untitled: 'Без названия', newTask: 'Новая задача', statuses: { todo: 'К работе' } },
    today: () => '2026-11-27',
    onChange: (change) => changes.push(change)
  })
}

function journal(): JournalEntry[] {
  return readFileSync(path.join(vault, JOURNAL_FILE), 'utf8')
    .trim()
    .split('\n')
    .map((line) => JSON.parse(line) as JournalEntry)
}

function taskFiles(): string[] {
  return readdirSync(path.join(vault, 'tasks')).filter((name) => name.endsWith('.md'))
}

beforeEach(() => {
  vault = mkdtempSync(path.join(tmpdir(), 'aec-tasks-'))
  changes = []
})

afterEach(() => {
  rmSync(vault, { recursive: true, force: true })
})

describe('TaskService', () => {
  it('creates a task as a file of its own and tells the windows', async () => {
    const service = await open()
    const task = await service.create({ title: 'Расчёт узла У-5', due: '2026-12-05' }, HUMAN)

    expect(taskFiles()).toEqual([`${task.id}-расчёт-узла-у-5.md`])
    expect(changes).toEqual([{ kind: 'tasks', ids: [task.id] }])
    // A second service on the same folder reads the same task back.
    const again = await open()
    expect(again.get(task.id)).toMatchObject({ title: 'Расчёт узла У-5', due: '2026-12-05' })
    await service.close()
    await again.close()
  })

  it('a title with control characters still makes a readable file (review T107)', async () => {
    const service = await open()
    const task = await service.create({ title: 'Узел\u0001\nвторая строка\u007f' }, HUMAN)
    expect(task.title).toBe('Узел вторая строка')
    const again = await open()
    expect(again.get(task.id)?.title).toBe('Узел вторая строка')
    await service.close()
    await again.close()
  })

  it('keeps both of two edits made at the same time', async () => {
    const service = await open()
    const task = await service.create({ title: 'Узел' }, HUMAN)

    // The board moves the card while the agent shifts its date — not awaited one by one.
    await Promise.all([
      service.update(task.id, { status: 'in-progress' }, HUMAN),
      service.update(task.id, { due: '2026-12-10' }, AGENT),
      service.addComment(task.id, { author: 'Иван', text: 'Сдвинул' }, HUMAN)
    ])

    const reread = await open()
    expect(reread.get(task.id)).toMatchObject({
      status: 'in-progress',
      due: '2026-12-10',
      comments: [expect.objectContaining({ author: 'Иван', text: 'Сдвинул' })]
    })
    await service.close()
    await reread.close()
  })

  it('picks up a file changed outside and ignores its own writes', async () => {
    const service = await open()
    const task = await service.create({ title: 'Узел' }, HUMAN)
    changes = []

    // Its own write coming back through the watcher changes nothing.
    await service.handleExternal([`tasks/${taskFiles()[0]}`])
    expect(changes).toEqual([])

    const file = path.join(vault, 'tasks', taskFiles()[0])
    writeFileSync(file, readFileSync(file, 'utf8').replace('title: "Узел"', 'title: "Узел У-7"'))
    await service.handleExternal([`tasks/${taskFiles()[0]}`])

    expect(service.get(task.id)?.title).toBe('Узел У-7')
    expect(changes).toEqual([{ kind: 'tasks', ids: [task.id] }])
    expect(journal().at(-1)).toMatchObject({ actor: 'external', id: task.id })
    await service.close()
  })

  it('applies a patch on top of an outside edit the watcher has not reported yet', async () => {
    const service = await open()
    const task = await service.create({ title: 'Узел' }, HUMAN)
    const file = path.join(vault, 'tasks', taskFiles()[0])
    writeFileSync(file, readFileSync(file, 'utf8').replace('Узел', 'Узел из редактора'))

    await service.update(task.id, { priority: 'high' }, HUMAN)

    const content = readFileSync(file, 'utf8')
    expect(content).toContain('Узел из редактора')
    expect(content).toContain('priority: "high"')
    await service.close()
  })

  it('picks up a task file added outside and forgets a deleted one', async () => {
    const service = await open()
    const task = await service.create({ title: 'Первая' }, HUMAN)
    writeFileSync(
      path.join(vault, 'tasks', 'zz-вторая.md'),
      '---\npm-task: true\nid: zz\ntitle: Вторая\n---\n'
    )
    await service.handleExternal(['tasks/zz-вторая.md'])
    expect(
      service
        .list()
        .map((item) => item.title)
        .sort()
    ).toEqual(['Вторая', 'Первая'])

    rmSync(
      path.join(
        vault,
        'tasks',
        taskFiles().find((name) => name.startsWith(task.id))!
      )
    )
    await service.handleExternal(['tasks'])
    expect(service.list().map((item) => item.id)).toEqual(['zz'])
    await service.close()
  })

  it('leaves an unreadable file alone and keeps the task it held', async () => {
    const service = await open()
    const task = await service.create({ title: 'Узел' }, HUMAN)
    const file = path.join(vault, 'tasks', taskFiles()[0])
    writeFileSync(file, '---\npm-task: [сломано\n---\n')

    await service.handleExternal([`tasks/${taskFiles()[0]}`])

    expect(service.get(task.id)?.title).toBe('Узел')
    expect(readFileSync(file, 'utf8')).toContain('сломано')
    // A later change does not write over the person's broken edit (review T107).
    await expect(service.update(task.id, { status: 'done' }, AGENT)).rejects.toThrow(
      'cannot be read'
    )
    await expect(
      service.addComment(task.id, { author: 'Иван', text: 'текст' } as never, HUMAN)
    ).rejects.toThrow()
    expect(readFileSync(file, 'utf8')).toContain('сломано')
    await service.close()
  })

  it('refuses a patch with a value of the wrong kind and writes nothing (full review H5)', async () => {
    const service = await open()
    const a = await service.create({ title: 'А', start: '2026-12-07' }, HUMAN)
    const bad: Record<string, unknown>[] = [
      { start: '05.12.2026' },
      { due: '2026-02-30' },
      { assignees: 'Иван' },
      { tags: ['ok', 3] },
      { status: { evil: true } },
      { type: 'epic' },
      { timeEstimate: Number.NaN },
      { customFields: { 'a\n---\nb': 1 } },
      // Review of the H5 fix: nested keys reach the YAML header too, and attachments of
      // the wrong shape made the write throw a TypeError instead of a clear refusal.
      { customFields: { ok: { 'a\n---\nb': 1 } } },
      { attachments: 'x' },
      { attachments: [{ source: 'project' }] }
    ]
    for (const patch of bad) {
      await expect(
        service.update(a.id, patch as never, AGENT),
        JSON.stringify(patch)
      ).rejects.toThrow('invalid')
    }
    await expect(service.create({ title: 'Б', due: 'завтра' } as never, AGENT)).rejects.toThrow(
      'invalid'
    )
    expect(service.get(a.id)?.start).toBe('2026-12-07')
    expect((await service.update(a.id, { start: '', due: '2026-12-09' }, AGENT)).due).toBe(
      '2026-12-09'
    )
    // The agent clears an estimate with null, as before the check.
    await service.update(a.id, { timeEstimate: 4 }, AGENT)
    expect(
      (await service.update(a.id, { timeEstimate: null } as never, AGENT)).timeEstimate
    ).toBeUndefined()
    await service.close()
  })

  it("refuses a parent that is the task's own subtask", async () => {
    const service = await open()
    const a = await service.create({ title: 'А' }, HUMAN)
    const b = await service.create({ title: 'Б', parentId: a.id }, HUMAN)
    await expect(service.update(a.id, { parentId: b.id }, HUMAN)).rejects.toThrow('own subtask')
    await service.close()
  })

  it(`keeps the agent's last ${JOURNAL_KEEP_REQUESTS} requests in the journal (review T107)`, async () => {
    const service = await open()
    const task = await service.create({ title: 'Узел' }, HUMAN)
    for (let i = 0; i < JOURNAL_KEEP_REQUESTS + 3; i++) {
      await service.update(
        task.id,
        { progress: i },
        { kind: 'agent', request: `r-${i}`, text: 'x' }
      )
    }
    await service.close()
    const reopened = await open()
    const requests = new Set(
      journal()
        .map((entry) => entry.request)
        .filter(Boolean)
    )
    expect(requests.size).toBe(JOURNAL_KEEP_REQUESTS)
    expect(requests.has('r-0')).toBe(false)
    expect(requests.has(`r-${JOURNAL_KEEP_REQUESTS + 2}`)).toBe(true)
    // The newest request still undoes.
    expect((await reopened.planUndo(`r-${JOURNAL_KEEP_REQUESTS + 2}`)).changes).toBe(1)
    await reopened.close()
  })

  it('undoing a deletion never writes outside tasks/ from a tampered journal (full review L15)', async () => {
    const service = await open()
    const task = await service.create({ title: 'Узел' }, HUMAN)
    await service.remove(task.id, AGENT)
    await service.close()
    const file = path.join(vault, JOURNAL_FILE)
    writeFileSync(
      file,
      readFileSync(file, 'utf8').replace(
        /"filePath":"tasks\/[^"]+"/g,
        JSON.stringify('filePath') + ':' + JSON.stringify('tasks/a\\..\\..\\notes\\x.md')
      )
    )
    const reopened = await open()
    await reopened.undoAgentRequest(AGENT.request, HUMAN, { overwrite: [] })
    await reopened.close()
    expect(existsSync(path.join(vault, 'notes', 'x.md'))).toBe(false)
    expect(taskFiles()).toHaveLength(1)
  })

  it("drops the person's edits older than the agent's oldest request (full review L14)", async () => {
    const service = await open()
    const task = await service.create({ title: 'Узел' }, HUMAN)
    for (let i = 0; i < 5; i++) await service.update(task.id, { progress: i }, HUMAN)
    await service.update(task.id, { progress: 50 }, { kind: 'agent', request: 'r-1', text: 'x' })
    await service.update(task.id, { progress: 60 }, HUMAN)
    await service.close()
    const reopened = await open()
    const lines = journal()
    expect(lines[0].request).toBe('r-1')
    expect(lines).toHaveLength(2)
    expect((await reopened.planUndo('r-1')).changes).toBe(1)
    await reopened.close()
  })

  it("a person's edit between two of the agent's changes is a conflict to ask about (full review M11)", async () => {
    const service = await open()
    const a = await service.create({ title: 'А' }, HUMAN)
    await service.update(a.id, { status: 'in-progress' }, AGENT)
    await service.update(a.id, { description: 'написал человек' }, HUMAN)
    await service.update(a.id, { priority: 'high' }, AGENT)

    const plan = await service.planUndo('req-1')
    expect(plan.conflicts.map((one) => one.label)).toHaveLength(1)
    await service.close()
  })

  it('never writes outside tasks/ for a planted id (stage 5 security review)', async () => {
    // A task file from a synced or shared project, or the agent's own file tools, can
    // carry any id. Undoing the agent's removal used to rebuild the file name from it.
    const outside = path.join(path.dirname(vault), `outside-${path.basename(vault)}`)
    const id = `../../${path.basename(outside)}/pwn`
    mkdirSync(path.join(vault, 'tasks'), { recursive: true })
    writeFileSync(
      path.join(vault, 'tasks', 'planted.md'),
      `---\npm-task: true\nid: "${id}"\ntitle: Подброшенная\n---\n`
    )
    const service = await open()
    const loaded = service.get(id)
    if (loaded) {
      await service.remove(id, AGENT)
      await service.undoAgentRequest(AGENT.request, HUMAN, { overwrite: [] }).catch(() => null)
    }
    await service.close()
    const escaped = existsSync(outside)
    rmSync(outside, { recursive: true, force: true })
    expect(escaped).toBe(false)
    expect(loaded).toBeNull()
  })

  it('follows a task file renamed outside, whichever event comes first (review T107)', async () => {
    for (const order of ['new-first', 'old-first'] as const) {
      const service = await open()
      const task = await service.create({ title: `Узел ${order}` }, HUMAN)
      const old = service.get(task.id)?.filePath ?? ''
      const renamed = `tasks/переименовано-${order}.md`
      renameSync(path.join(vault, ...old.split('/')), path.join(vault, ...renamed.split('/')))
      const events = order === 'new-first' ? [renamed, old] : [old, renamed]
      for (const rel of events) await service.handleExternal([rel])
      expect(service.get(task.id)?.filePath).toBe(renamed)
      expect(service.list().filter((one) => one.id === task.id)).toHaveLength(1)
      // A change lands in the renamed file, no second file appears.
      await service.update(task.id, { progress: 40 }, HUMAN)
      expect(readFileSync(path.join(vault, ...renamed.split('/')), 'utf8')).toContain('40')
      expect(existsSync(path.join(vault, ...old.split('/')))).toBe(false)
      await service.close()
    }
  })

  it('journals who changed what, with the agent request', async () => {
    const service = await open()
    const task = await service.create({ title: 'Узел' }, HUMAN)
    await service.update(task.id, { status: 'done' }, AGENT)

    const [created, done] = journal()
    expect(created).toMatchObject({ actor: 'human', kind: 'task', id: task.id, before: null })
    expect(done).toMatchObject({ actor: 'agent', request: 'req-1', id: task.id })
    expect((done.before as { status: string }).status).toBe('todo')
    expect((done.after as { status: string; completed: string }).completed).toBe('2026-11-27')
    await service.close()
  })

  it('deletes a task and keeps its subtasks as top-level tasks', async () => {
    const service = await open()
    const parent = await service.create({ title: 'Раздел' }, HUMAN)
    const child = await service.create({ title: 'Лист', parentId: parent.id }, HUMAN)
    await service.remove(parent.id, HUMAN)

    expect(service.get(parent.id)).toBeNull()
    expect(service.get(child.id)?.parentId).toBeNull()
    expect(taskFiles()).toHaveLength(1)
    await expect(service.update('нет', { title: 'x' }, HUMAN)).rejects.toBeInstanceOf(
      TaskServiceError
    )
    await service.close()
  })

  it('writes people and the board as YAML files', async () => {
    const service = await open()
    await service.setPeople([{ id: 'ivan', name: 'Иван', roles: ['КЖ'], color: '#112233' }], HUMAN)
    const board = service.getBoard()
    board.columns[0].hidden = true
    await service.setBoard(board, HUMAN)

    const again = await open()
    expect(again.getPeople()).toEqual([
      { id: 'ivan', name: 'Иван', roles: ['КЖ'], color: '#112233' }
    ])
    expect(again.getBoard().columns[0]).toMatchObject({
      id: 'todo',
      label: 'К работе',
      hidden: true
    })
    expect(changes).toContainEqual({ kind: 'people' })
    expect(changes).toContainEqual({ kind: 'board' })
    await service.close()
    await again.close()
  })
})
