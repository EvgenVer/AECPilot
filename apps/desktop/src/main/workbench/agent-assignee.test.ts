// Task T103 (UR58) on a temporary folder with a fake gateway: the person's assignment
// starts one chat with the task's text, the answer becomes the agent's comment and the
// task goes to «На проверку»; an assignment by the agent starts nothing; the result is
// undone together with the agent's request.

import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'

import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import {
  abandonAgentRuns,
  AGENT_ASSIGNEE,
  handedToAgent,
  handOverToAgent,
  resetAgentAssigneeForTest,
  type AgentAssigneeLabels,
  type AgentSessionRunner,
  type TurnEnd
} from './agent-assignee'
import { TaskService } from './task-service'

const HUMAN = { kind: 'human' } as const
const LABELS: AgentAssigneeLabels = {
  prompt: ({ title, id, body, files }) => `Задача «${title}» (${id})\n${body}\nФайлы:\n${files}`,
  noFiles: 'нет',
  failed: (status, text) => `Не закончено (${status}): ${text}`,
  notStarted: (error) => `Не начато: ${error}`,
  tooLong: 'слишком долго'
}

let vault: string
let service: TaskService
let prompts: string[]
let ends: ((end: TurnEnd) => void)[]

const runner: AgentSessionRunner = {
  start: async (text, onEnd) => {
    prompts.push(text)
    ends.push(onEnd)
    return { sessionId: `s-${prompts.length}`, request: { id: `req-${prompts.length}`, text } }
  }
}

beforeEach(async () => {
  vault = mkdtempSync(path.join(tmpdir(), 'aec-agent-task-'))
  service = await TaskService.open({
    vaultPath: vault,
    labels: { untitled: 'Без названия', newTask: 'Новая задача', statuses: { todo: 'К работе' } },
    today: () => '2026-11-28'
  })
  prompts = []
  ends = []
  resetAgentAssigneeForTest()
})

afterEach(async () => {
  await service.close()
  rmSync(vault, { recursive: true, force: true })
})

describe('the assignee «агент»', () => {
  it('a dropped link to the core closes the hand-over; the task can be handed over again (review T107)', async () => {
    const task = await service.create({ title: 'Узел' }, HUMAN)
    await handOverToAgent(service, task, [], runner, LABELS)
    abandonAgentRuns('связь прервалась')
    await expect
      .poll(() =>
        service
          .get(task.id)
          ?.comments.map((one) => one.text)
          .join('|')
      )
      .toContain('Не закончено (interrupted): связь прервалась')
    // The late end of the old turn changes nothing; a new hand-over starts a new chat.
    ends[0]({ status: 'complete', text: 'поздно' })
    await handOverToAgent(service, task, [], runner, LABELS)
    expect(prompts).toHaveLength(2)
    expect(service.get(task.id)?.comments.some((one) => one.text === 'поздно')).toBe(false)
  })

  it('the result reaches its own project after the person opened another one (review T107)', async () => {
    const task = await service.create({ title: 'Узел' }, HUMAN)
    await handOverToAgent(service, task, [], runner, LABELS)
    await service.close()
    ends[0]({ status: 'complete', text: 'готово' })
    await expect
      .poll(async () => {
        const again = await TaskService.open({
          vaultPath: vault,
          labels: {
            untitled: 'Без названия',
            newTask: 'Новая задача',
            statuses: { todo: 'К работе' }
          },
          today: () => '2026-11-28'
        })
        const text =
          again
            .get(task.id)
            ?.comments.map((one) => one.text)
            .join('|') ?? ''
        await again.close()
        return text
      })
      .toContain('готово')
  })

  it('only a change that adds the agent hands the task over', async () => {
    const task = await service.create({ title: 'Проверить узел' }, HUMAN)
    const given = { ...task, assignees: [AGENT_ASSIGNEE] }
    expect(handedToAgent(task, given)).toBe(true)
    expect(handedToAgent(given, { ...given, title: 'другое' })).toBe(false)
    expect(handedToAgent(null, given)).toBe(true)
  })

  it('a new chat gets the task; the answer is a comment, the task goes to review', async () => {
    const task = await service.create(
      { title: 'Проверить анкеровку', description: 'Узел У-5 по КЖ-3', assignees: ['agent'] },
      HUMAN
    )
    await handOverToAgent(service, task, ['КЖ/узел У-5.pdf'], runner, LABELS)
    expect(prompts).toHaveLength(1)
    expect(prompts[0]).toContain('Проверить анкеровку')
    expect(prompts[0]).toContain('Узел У-5 по КЖ-3')
    expect(prompts[0]).toContain('КЖ/узел У-5.pdf')
    expect(service.get(task.id)?.status).toBe('in-progress')

    // A second hand-over of a task still running starts nothing.
    await handOverToAgent(service, task, [], runner, LABELS)
    expect(prompts).toHaveLength(1)

    ends[0]({ status: 'complete', text: 'Анкеровка достаточна: 40d.' })
    await expect.poll(() => service.get(task.id)?.status).toBe('review')
    const after = service.get(task.id)!
    expect(after.comments.at(-1)).toMatchObject({
      author: 'AECPilot',
      text: 'Анкеровка достаточна: 40d.'
    })

    // The comment and the status are the agent's changes of its request: undone together.
    const preview = await service.planUndo('req-1')
    expect(preview.tasks).toBe(1)
    await service.undoAgentRequest('req-1', HUMAN, { overwrite: [] })
    expect(service.get(task.id)).toMatchObject({ status: 'todo', comments: [] })
  })

  it('a turn that did not finish is said in a comment, the status stays', async () => {
    const task = await service.create({ title: 'Расчёт', assignees: ['agent'] }, HUMAN)
    await handOverToAgent(service, task, [], runner, LABELS)
    ends[0]({ status: 'error', text: 'нет ключа модели' })
    await expect.poll(() => service.get(task.id)?.comments.length).toBe(1)
    expect(service.get(task.id)).toMatchObject({ status: 'in-progress' })
    expect(service.get(task.id)?.comments[0].text).toContain('нет ключа модели')
  })

  it('no gateway, or a start that fails: the task says why', async () => {
    const task = await service.create({ title: 'Расчёт', assignees: ['agent'] }, HUMAN)
    await handOverToAgent(service, task, [], null, LABELS)
    expect(service.get(task.id)?.comments[0].text).toMatch(/Не начато/)
    const broken: AgentSessionRunner = {
      start: async () => {
        throw new Error('шлюз недоступен')
      }
    }
    await handOverToAgent(service, task, [], broken, LABELS)
    expect(service.get(task.id)?.comments[1].text).toContain('шлюз недоступен')
  })

  it('a status change that fails after the chat started still takes the result (full review L16)', async () => {
    const task = await service.create({ title: 'Расчёт', assignees: ['agent'] }, HUMAN)
    const update = service.update.bind(service)
    let failOnce = true
    service.update = (async (...args: Parameters<typeof update>) => {
      if (failOnce && args[1].status === 'in-progress') {
        failOnce = false
        throw new Error('disk busy')
      }
      return update(...args)
    }) as typeof update
    await handOverToAgent(service, task, [], runner, LABELS)
    expect(service.get(task.id)?.comments ?? []).toHaveLength(0)

    ends[0]({ status: 'complete', text: 'Готово' })
    await expect.poll(() => service.get(task.id)?.comments.at(-1)?.text).toBe('Готово')
  })

  it('an answer before start returns is not lost', async () => {
    const quick: AgentSessionRunner = {
      start: async (_text, onEnd) => {
        onEnd({ status: 'complete', text: 'Готово' })
        return { sessionId: 's', request: { id: 'req-q', text: '' } }
      }
    }
    const task = await service.create({ title: 'Короткая', assignees: ['agent'] }, HUMAN)
    await handOverToAgent(service, task, [], quick, LABELS)
    expect(service.get(task.id)).toMatchObject({ status: 'review' })
  })
})
