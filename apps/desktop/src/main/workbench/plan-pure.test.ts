// Task T102 (AC17 п. 3): the planner never gives one person two tasks on a day, never
// starts a task before its predecessors end, keeps roles and days off.

import { describe, expect, it } from 'vitest'

import {
  isPlanDate,
  movePatch,
  planOrder,
  planSchedule,
  taskDays,
  type PlanInput,
  type PlanResult,
  type PlanTask
} from './plan-pure'

function task(id: string, extra: Partial<PlanTask> = {}): PlanTask {
  return { id, type: 'task', priority: 'medium', dependencies: [], effortHours: 8, ...extra }
}

const DAY = 86_400_000
function eachDay(from: string, to: string): string[] {
  const out: string[] = []
  for (let t = Date.parse(`${from}T00:00:00Z`); t <= Date.parse(`${to}T00:00:00Z`); t += DAY) {
    out.push(new Date(t).toISOString().slice(0, 10))
  }
  return out
}
const weekend = (date: string): boolean =>
  [0, 6].includes(new Date(`${date}T00:00:00Z`).getUTCDay())

/** Every rule AC17 п. 3 names, checked on a result. */
function checkPlan(input: PlanInput, result: PlanResult): void {
  const byTask = new Map(result.assignments.map((one) => [one.taskId, one]))
  const days = new Map<string, Set<string>>()
  for (const one of result.assignments) {
    const source = input.tasks.find((t) => t.id === one.taskId)!
    expect(one.start >= input.start, `${one.taskId} starts before the plan`).toBe(true)
    expect(one.due >= one.start).toBe(true)
    for (const dep of source.dependencies) {
      const before = byTask.get(dep)
      if (before)
        expect(one.start > before.due, `${one.taskId} starts before ${dep} ends`).toBe(true)
    }
    if (one.personId === null) continue
    const person = input.people.find((p) => p.id === one.personId)!
    if (source.role) expect(person.roles).toContain(source.role)
    if (source.pinned) expect(one.personId).toBe(source.pinned)
    const worked = eachDay(one.start, one.due).filter(
      (date) =>
        !weekend(date) &&
        !(input.holidays ?? []).includes(date) &&
        !(person.away ?? []).some((range) => range.from <= date && date <= range.to)
    )
    expect(worked, `${one.taskId} has ${one.days} working days`).toHaveLength(one.days)
    expect(worked[0]).toBe(one.start)
    const taken = days.get(one.personId) ?? new Set<string>()
    for (const date of worked) {
      expect(taken.has(date), `${one.personId} has two tasks on ${date}`).toBe(false)
      taken.add(date)
    }
    days.set(one.personId, taken)
  }
}

describe('the plan of a project across its people', () => {
  it('«разложи задачи раздела КР на трёх человек»: no overlaps, dependencies kept', () => {
    const input: PlanInput = {
      start: '2026-12-07', // a Monday
      people: [
        { id: 'ivan', roles: ['расчёт'] },
        { id: 'olga', roles: ['чертежи'] },
        { id: 'petr', roles: ['расчёт', 'чертежи'] }
      ],
      tasks: [
        task('loads', { role: 'расчёт', effortHours: 16, priority: 'high' }),
        task('frame', { role: 'расчёт', effortHours: 24, dependencies: ['loads'] }),
        task('slab', { role: 'расчёт', effortHours: 16, dependencies: ['loads'] }),
        task('dwg-frame', { role: 'чертежи', effortHours: 24, dependencies: ['frame'] }),
        task('dwg-slab', { role: 'чертежи', effortHours: 16, dependencies: ['slab'] }),
        task('issue', { type: 'milestone', dependencies: ['dwg-frame', 'dwg-slab'] })
      ]
    }
    const result = planSchedule(input)
    expect(result.unplaced).toEqual([])
    checkPlan(input, result)
    const at = (id: string) => result.assignments.find((one) => one.taskId === id)!
    expect(at('loads')).toMatchObject({ start: '2026-12-07', due: '2026-12-08' })
    // frame and slab run side by side on the two people who can calculate.
    expect(at('frame').start).toBe('2026-12-09')
    expect(at('slab').start).toBe('2026-12-09')
    expect(at('frame').personId).not.toBe(at('slab').personId)
    expect(at('issue')).toMatchObject({ personId: null, days: 0 })
    expect(at('issue').start > at('dwg-frame').due).toBe(true)
    expect(result.finish).toBe(at('issue').due)
  })

  it('weekends, holidays and days away are not worked; a task spans them', () => {
    const input: PlanInput = {
      start: '2026-12-10', // Thursday
      holidays: ['2026-12-11'],
      people: [{ id: 'ivan', roles: [], away: [{ from: '2026-12-14', to: '2026-12-15' }] }],
      tasks: [task('a', { effortHours: 24 })]
    }
    const result = planSchedule(input)
    // Thu 10, (Fri 11 holiday, weekend, Mon–Tue away), Wed 16, Thu 17.
    expect(result.assignments[0]).toMatchObject({ start: '2026-12-10', due: '2026-12-17' })
    checkPlan(input, result)
  })

  it('a pinned task goes to its person, a role nobody has is reported', () => {
    const input: PlanInput = {
      start: '2026-12-07',
      people: [
        { id: 'ivan', roles: ['расчёт'] },
        { id: 'olga', roles: ['расчёт'] }
      ],
      tasks: [
        task('a', { pinned: 'olga' }),
        task('b', { role: 'нормоконтроль' }),
        task('c', { dependencies: ['b'] })
      ]
    }
    const result = planSchedule(input)
    expect(result.assignments.find((one) => one.taskId === 'a')?.personId).toBe('olga')
    expect(result.unplaced).toEqual([
      { taskId: 'b', reason: 'no-person' },
      { taskId: 'c', reason: 'blocked' }
    ])
  })

  it('a dependency cycle is reported, not looped on', () => {
    const result = planSchedule({
      start: '2026-12-07',
      people: [{ id: 'ivan', roles: [] }],
      tasks: [task('a', { dependencies: ['b'] }), task('b', { dependencies: ['a'] }), task('c')]
    })
    expect(result.unplaced.map((one) => one.reason)).toEqual(['cycle', 'cycle'])
    expect(result.assignments.map((one) => one.taskId)).toEqual(['c'])
  })

  it('a task outside the plan holds its dependents until its due date unless it is done', () => {
    const result = planSchedule({
      start: '2026-12-07',
      people: [{ id: 'ivan', roles: [] }],
      fixed: [
        { id: 'survey', due: '2026-12-09', done: false },
        { id: 'old', due: '2026-12-31', done: true }
      ],
      tasks: [task('a', { dependencies: ['survey', 'old'] })]
    })
    expect(result.assignments[0].start).toBe('2026-12-10')
  })

  it('higher priority goes first among ready tasks', () => {
    const { order } = planOrder([
      task('low', { priority: 'low' }),
      task('crit', { priority: 'critical' })
    ])
    expect(order.map((one) => one.id)).toEqual(['crit', 'low'])
  })

  it('effort in hours becomes working days', () => {
    expect(taskDays(task('a', { effortHours: 4 }))).toBe(1)
    expect(taskDays(task('a', { effortHours: 9 }))).toBe(2)
    expect(taskDays(task('a', { effortHours: undefined }))).toBe(1)
    expect(taskDays(task('a', { type: 'milestone' }))).toBe(0)
    expect(isPlanDate('2026-02-30')).toBe(false)
  })

  it('random plans keep every rule', () => {
    let seed = 7
    const rand = (n: number): number => {
      seed = (seed * 1103515245 + 12345) % 2 ** 31
      return seed % n
    }
    const roles = ['расчёт', 'чертежи', 'нормоконтроль']
    for (let round = 0; round < 60; round += 1) {
      const people = Array.from({ length: 1 + rand(4) }, (_, i) => ({
        id: `p${i}`,
        roles: roles.filter(() => rand(2) === 0),
        away: rand(3) === 0 ? [{ from: '2026-12-14', to: '2026-12-18' }] : []
      }))
      const tasks: PlanTask[] = Array.from({ length: 2 + rand(25) }, (_, i) =>
        task(`t${i}`, {
          effortHours: rand(5) === 0 ? undefined : 1 + rand(40),
          type: rand(10) === 0 ? 'milestone' : 'task',
          priority: ['critical', 'high', 'medium', 'low'][rand(4)],
          role: rand(2) === 0 ? roles[rand(3)] : undefined,
          dependencies: Array.from({ length: rand(3) }, () => `t${rand(Math.max(1, i))}`).filter(
            (id) => id !== `t${i}`
          )
        })
      )
      const input: PlanInput = { start: '2026-12-07', people, tasks, holidays: ['2026-12-31'] }
      const result = planSchedule(input)
      expect(result.assignments.length + result.unplaced.length).toBe(tasks.length)
      checkPlan(input, result)
    }
  })

  it('three hundred tasks on five people plan in well under two seconds', () => {
    const tasks = Array.from({ length: 300 }, (_, i) =>
      task(`t${i}`, { effortHours: 8 + (i % 5) * 8, dependencies: i > 3 ? [`t${i - 3}`] : [] })
    )
    const people = Array.from({ length: 5 }, (_, i) => ({ id: `p${i}`, roles: [] }))
    const began = performance.now()
    planSchedule({ start: '2026-12-07', people, tasks })
    expect(performance.now() - began).toBeLessThan(2000)
  })
})

describe('movePatch', () => {
  it('leaves a date nobody can read as it is written while the other one changes', () => {
    const now = { start: '10.12.2026', due: '2026-12-15' }
    expect(movePatch(now, { start: '10.12.2026', due: '2026-12-16' })).toEqual({
      patch: { due: '2026-12-16' },
      readable: false
    })
    expect(movePatch(now, { start: '11.12.2026', due: '2026-12-16' })).toBeNull()
    expect(movePatch(now, { start: '2026-12-20', due: '2026-12-16' })).toBeNull()
    expect(movePatch(now, { start: '', due: '' })).toEqual({
      patch: { start: '', due: '' },
      readable: true
    })
  })
})
