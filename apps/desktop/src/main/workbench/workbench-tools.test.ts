// The agent's task tools (task T99, UR62) on a temporary folder: the person's yes for a
// delete and for more than five tasks, and the undo of one request with a conflict.

import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'

import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import { currentAgentRequest, noteAgentTurn, resetAgentRequestsForTest } from './agent-request'
import { JOURNAL_FILE, TaskService } from './task-service'
import { BULK_CONFIRM_LIMIT, callWorkbenchTool, type ToolContext } from './workbench-tools'

const HUMAN = { kind: 'human' } as const

let vault: string
let service: TaskService
let request: { id: string; text: string }
let answers: boolean[]
let asked: string[]

const ctx: ToolContext = {
  service: () => service,
  request: () => request,
  confirm: async ({ message }) => {
    asked.push(message)
    return answers.shift() ?? false
  }
}

async function call(name: string, args: unknown): Promise<{ ok: boolean; value: unknown }> {
  const result = await callWorkbenchTool(name, args, ctx)
  const first = result.content[0]
  const text = first?.type === 'text' ? first.text : ''
  return { ok: !result.isError, value: result.isError ? text : JSON.parse(text) }
}

function taskFiles(): string[] {
  return readdirSync(path.join(vault, 'tasks')).filter((name) => name.endsWith('.md'))
}

beforeEach(async () => {
  vault = mkdtempSync(path.join(tmpdir(), 'aec-tools-'))
  service = await TaskService.open({
    vaultPath: vault,
    labels: { untitled: 'Без названия', newTask: 'Новая задача', statuses: { todo: 'К работе' } },
    today: () => '2026-11-28'
  })
  request = { id: 'req-1', text: 'разложи задачи' }
  answers = []
  asked = []
})

afterEach(async () => {
  await service.close()
  rmSync(vault, { recursive: true, force: true })
})

describe('aec-workbench tools', () => {
  it('without an open project every tool says so', async () => {
    const result = await callWorkbenchTool('tasks_list', {}, { ...ctx, service: () => null })
    expect(result.isError).toBe(true)
  })

  it('creates, filters and comments as the agent of the request', async () => {
    const made = await call('task_create', { title: 'Узел У-5', assignees: ['ivan'], id: 'x' })
    expect(made.ok).toBe(true)
    const id = (made.value as { id: string }).id
    expect(id).not.toBe('x')
    await call('task_create', { title: 'Смета' })

    const list = await call('tasks_list', { assignee: 'ivan' })
    expect((list.value as { title: string }[]).map((task) => task.title)).toEqual(['Узел У-5'])

    const commented = await call('task_comment', { id, text: 'Готово, см. расчёт' })
    expect((commented.value as { comments: { text: string }[] }).comments[0].text).toBe(
      'Готово, см. расчёт'
    )
    const [summary] = (await call('agent_requests', {})).value as {
      request: string
      text: string
      changes: unknown[]
    }[]
    expect(summary).toMatchObject({ request: 'req-1', text: 'разложи задачи' })
    expect(summary.changes).toHaveLength(2)
  })

  it('deletes only on the person’s yes', async () => {
    const { id } = await service.create({ title: 'Лишняя' }, HUMAN)
    answers = [false]
    expect((await call('task_delete', { id })).ok).toBe(false)
    expect(service.get(id)).not.toBeNull()
    answers = [true]
    expect((await call('task_delete', { id })).ok).toBe(true)
    expect(service.get(id)).toBeNull()
    expect(asked).toHaveLength(2)
  })

  it(`changes up to ${BULK_CONFIRM_LIMIT} tasks at once without asking, more only on a yes`, async () => {
    const ids: string[] = []
    for (let i = 0; i < BULK_CONFIRM_LIMIT + 1; i++) {
      ids.push((await service.create({ title: `Лист ${i}` }, HUMAN)).id)
    }
    const five = await call('tasks_update_many', {
      ids: ids.slice(0, BULK_CONFIRM_LIMIT),
      patch: { priority: 'high' }
    })
    expect(five.ok).toBe(true)
    expect(asked).toHaveLength(0)

    answers = [false]
    const six = await call('tasks_update_many', { ids, patch: { status: 'done' } })
    expect(six.ok).toBe(false)
    expect(service.list().every((task) => task.status !== 'done')).toBe(true)
    expect(asked).toHaveLength(1)
  })

  it('undoes one request: created tasks go, changed ones come back, deleted ones return', async () => {
    const kept = await service.create({ title: 'Было', due: '2026-12-01' }, HUMAN)
    const doomed = await service.create({ title: 'Удалённая' }, HUMAN)

    await call('task_create', { title: 'Новая от агента' })
    await call('task_update', { id: kept.id, due: '2026-12-20', title: 'Стало' })
    answers = [true]
    await call('task_delete', { id: doomed.id })

    // Another request afterwards is not undone with this one.
    request = { id: 'req-2', text: 'ещё одна' }
    const other = await call('task_create', { title: 'Из другого запроса' })

    // The undo deletes the task the request created: it asks first, like a delete.
    answers = [false]
    expect((await call('agent_request_undo', { request_id: 'req-1' })).ok).toBe(false)
    expect(service.list()).toHaveLength(3)
    answers = [true]
    const undo = await call('agent_request_undo', { request_id: 'req-1' })
    expect(undo.ok).toBe(true)
    const titles = service
      .list()
      .map((task) => task.title)
      .sort()
    expect(titles).toEqual(['Было', 'Из другого запроса', 'Удалённая'])
    expect(service.get(kept.id)?.due).toBe('2026-12-01')
    expect(service.get(doomed.id)).not.toBeNull()
    expect(service.get((other.value as { id: string }).id)).not.toBeNull()
    expect(taskFiles()).toHaveLength(3)
    // The delete, then the undo twice; no conflict, so nobody was asked about one.
    expect(asked).toHaveLength(3)
    // Undone once is undone: a second undo of the same request finds nothing.
    expect((await call('agent_request_undo', { request_id: 'req-1' })).ok).toBe(false)
  })

  it('a task the person changed after the agent is a conflict: kept on «no», overwritten on «yes»', async () => {
    const task = await service.create({ title: 'Узел', due: '2026-12-01' }, HUMAN)
    await call('task_update', { id: task.id, due: '2026-12-10' })
    await service.update(task.id, { progress: 50 }, HUMAN)

    answers = [false]
    const kept = await call('agent_request_undo', { request_id: 'req-1' })
    expect(kept.ok).toBe(true)
    expect(asked).toHaveLength(1)
    expect(service.get(task.id)).toMatchObject({ due: '2026-12-10', progress: 50 })
    expect(kept.value).toMatchObject({ restored: [], kept: ['Узел'] })

    answers = [true]
    await call('agent_request_undo', { request_id: 'req-1' })
    expect(service.get(task.id)?.due).toBe('2026-12-01')
  })

  it('a request with nothing to undo says so', async () => {
    expect((await call('agent_request_undo', { request_id: 'nope' })).ok).toBe(false)
  })

  it(`an undo that puts back more than ${BULK_CONFIRM_LIMIT} tasks asks first`, async () => {
    const ids: string[] = []
    for (let i = 0; i < BULK_CONFIRM_LIMIT + 1; i++) {
      ids.push((await service.create({ title: `Лист ${i}`, due: '2026-12-01' }, HUMAN)).id)
    }
    // The sixth date move of the request asks (the rule counts the whole request).
    answers = [true]
    for (const id of ids) await call('task_update', { id, due: '2026-12-31' })
    expect(asked).toHaveLength(1)
    request = { id: 'req-2', text: 'отмени' }
    answers = [false]
    expect((await call('agent_request_undo', { request_id: 'req-1' })).ok).toBe(false)
    expect(service.list().every((task) => task.due === '2026-12-31')).toBe(true)
    answers = [true]
    expect((await call('agent_request_undo', { request_id: 'req-1' })).ok).toBe(true)
    expect(service.list().every((task) => task.due === '2026-12-01')).toBe(true)
  })

  it(`moving the dates of more than ${BULK_CONFIRM_LIMIT} tasks one by one asks once per request (review T107)`, async () => {
    request = { id: 'req-dates', text: 'перенеси сроки' }
    const ids: string[] = []
    for (let i = 0; i < BULK_CONFIRM_LIMIT + 2; i++) {
      ids.push((await service.create({ title: `Лист ${i}`, due: '2026-12-01' }, HUMAN)).id)
    }
    for (const id of ids.slice(0, BULK_CONFIRM_LIMIT)) {
      expect((await call('task_update', { id, due: '2026-12-20' })).ok).toBe(true)
    }
    // Moving one of the same five again, or changing a title, does not ask.
    expect((await call('task_update', { id: ids[0], due: '2026-12-21' })).ok).toBe(true)
    expect((await call('task_update', { id: ids[5], title: 'Лист 5 (новое имя)' })).ok).toBe(true)
    expect(asked).toHaveLength(0)
    answers = [false]
    expect((await call('task_update', { id: ids[5], due: '2026-12-20' })).ok).toBe(false)
    expect(service.get(ids[5])?.due).toBe('2026-12-01')
    expect(asked[0]).toContain('(6)')
    answers = [true]
    expect((await call('task_update', { id: ids[5], due: '2026-12-20' })).ok).toBe(true)
    expect((await call('task_update', { id: ids[6], due: '2026-12-20' })).ok).toBe(true)
    expect(asked).toHaveLength(2)
    // Another request counts from zero.
    request = { id: 'req-9', text: 'другой' }
    expect((await call('task_update', { id: ids[6], due: '2026-12-22' })).ok).toBe(true)
    expect(asked).toHaveLength(2)
  })

  it('a bulk change that fails on one task changes none (review T107)', async () => {
    const a = await service.create({ title: 'А' }, HUMAN)
    const b = await service.create({ title: 'Б', parentId: a.id }, HUMAN)
    const result = await call('tasks_update_many', { ids: [b.id, a.id], patch: { parentId: b.id } })
    expect(result.ok).toBe(false)
    expect(service.get(a.id)?.parentId).toBeNull()
  })

  it('an outside edit the watcher has not reported yet is a conflict, not overwritten', async () => {
    const task = await service.create({ title: 'Узел', due: '2026-12-01' }, HUMAN)
    await call('task_update', { id: task.id, due: '2026-12-10' })
    const file = path.join(vault, ...(service.get(task.id)?.filePath ?? '').split('/'))
    writeFileSync(file, readFileSync(file, 'utf8').replace('2026-12-10', '2026-12-15'), 'utf8')
    request = { id: 'req-2', text: 'отмени' }
    answers = [false]
    const undo = await call('agent_request_undo', { request_id: 'req-1' })
    expect(asked).toHaveLength(1)
    expect(undo.value).toMatchObject({ kept: ['Узел'] })
    expect(service.get(task.id)?.due).toBe('2026-12-15')
  })

  it('a parent and its child deleted in one request come back linked', async () => {
    const parent = await service.create({ title: 'Раздел КЖ' }, HUMAN)
    const child = await service.create({ title: 'Узел У-5', parentId: parent.id }, HUMAN)
    answers = [true, true]
    await call('task_delete', { id: child.id })
    await call('task_delete', { id: parent.id })
    expect(service.list()).toHaveLength(0)
    request = { id: 'req-2', text: 'верни' }
    expect((await call('agent_request_undo', { request_id: 'req-1' })).ok).toBe(true)
    expect(service.get(child.id)?.parentId).toBe(parent.id)
  })

  it('people and the board come back too; removing people asks first', async () => {
    await service.setPeople([{ id: 'ivan', name: 'Иван', roles: ['КЖ'], color: '#c00' }], HUMAN)
    answers = [false]
    expect((await call('people_set', { people: [] })).ok).toBe(false)
    expect(service.getPeople()).toHaveLength(1)
    await call('people_set', {
      people: [
        { id: 'ivan', name: 'Иван', roles: ['КЖ'] },
        { id: 'olga', name: 'Ольга', roles: ['АР'] }
      ]
    })
    request = { id: 'req-2', text: 'верни' }
    expect((await call('agent_request_undo', { request_id: 'req-1' })).ok).toBe(true)
    expect(service.getPeople().map((person) => person.name)).toEqual(['Иван'])
  })

  it('changing the id of a person asks like removing them (review T107)', async () => {
    await service.setPeople([{ id: 'ivan', name: 'Иван', roles: ['КЖ'], color: '#c00' }], HUMAN)
    answers = [false]
    expect(
      (await call('people_set', { people: [{ id: 'ivan2', name: 'Иван', roles: ['КЖ'] }] })).ok
    ).toBe(false)
    expect(service.getPeople().map((person) => person.id)).toEqual(['ivan'])
  })

  it('a journal line cut by a crash does not swallow the next one', async () => {
    await call('task_create', { title: 'Первая' })
    await service.close()
    const journal = path.join(vault, JOURNAL_FILE)
    writeFileSync(journal, `${readFileSync(journal, 'utf8')}{"at":"2026-11-28T`, 'utf8')
    service = await TaskService.open({
      vaultPath: vault,
      labels: { untitled: 'Без названия', newTask: 'Новая задача', statuses: { todo: 'К работе' } },
      today: () => '2026-11-28'
    })
    await call('task_create', { title: 'Вторая' })
    const [summary] = (await call('agent_requests', {})).value as { changes: unknown[] }[]
    expect(summary.changes).toHaveLength(2)
  })
})

describe('the agent request', () => {
  it('opens a request per turn the person starts, not per status check', () => {
    resetAgentRequestsForTest()
    const outside = currentAgentRequest()
    expect(currentAgentRequest().id).toBe(outside.id)
    noteAgentTurn('prompt.submit', { session_id: 's1', text: '  разложи   задачи ' })
    const first = currentAgentRequest()
    expect(first.id).not.toBe(outside.id)
    expect(first.text).toBe('разложи задачи')
    noteAgentTurn('command.dispatch', { name: 'aec-filter-status', session_id: 's1' })
    noteAgentTurn('session.list', {})
    expect(currentAgentRequest().id).toBe(first.id)
    noteAgentTurn('prompt.submit', { session_id: 's1', text: 'x'.repeat(300) })
    expect(currentAgentRequest().text).toHaveLength(201)
  })
})
