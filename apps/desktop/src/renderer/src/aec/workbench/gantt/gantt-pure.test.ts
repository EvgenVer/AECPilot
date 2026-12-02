import { describe, expect, it } from 'vitest'

import type { PlanDraft, ProjectTask } from '../../../../../shared/workbench'

import { dependencyLinks, ganttRange, ganttRows, monthSpans } from './gantt-pure'

function task(id: string, extra: Partial<ProjectTask> = {}): ProjectTask {
  return {
    id,
    title: id,
    description: '',
    type: 'task',
    status: 'todo',
    priority: 'medium',
    start: '',
    due: '',
    progress: 0,
    completed: '',
    assignees: [],
    tags: [],
    subtasks: [],
    dependencies: [],
    customFields: {},
    createdAt: '',
    updatedAt: '',
    parentId: null,
    attachments: [],
    comments: [],
    ...extra
  }
}

describe('Gantt geometry', () => {
  it('rows go by start date, undated last; a due-only task is a milestone', () => {
    const rows = ganttRows(
      [
        task('b', { start: '2026-12-09', due: '2026-12-10' }),
        task('none'),
        task('a', { start: '2026-12-07', due: '2026-12-08' }),
        task('m', { due: '2026-12-08' })
      ],
      null
    )
    expect(rows.map((row) => row.task.id)).toEqual(['a', 'm', 'b', 'none'])
    expect(rows[1]).toMatchObject({ start: '2026-12-08', due: '2026-12-08', milestone: true })
  })

  it('a draft draws its dates and remembers where the task was', () => {
    const draft: PlanDraft = {
      id: 'plan-1',
      createdAt: '',
      by: 'agent',
      items: [{ taskId: 'a', personId: 'ivan', start: '2026-12-14', due: '2026-12-15' }],
      unplaced: [],
      finish: '2026-12-15',
      base: {}
    }
    const [row] = ganttRows([task('a', { start: '2026-12-07', due: '2026-12-08' })], draft)
    expect(row).toMatchObject({
      start: '2026-12-14',
      draftPerson: 'ivan',
      was: { start: '2026-12-07', due: '2026-12-08' }
    })
  })

  it('the axis covers every bar and today with a margin', () => {
    const rows = ganttRows([task('a', { start: '2026-12-07', due: '2027-03-01' })], null)
    const range = ganttRange(rows, '2026-12-01')
    expect(range.from).toBe('2026-11-28')
    expect(range.days).toBe(94 + 7)
  })

  it('a date that is not a day does not break the axis (full review H5)', () => {
    const rows = ganttRows(
      [
        task('a', { start: '2026-12-07', due: '2026-12-08' }),
        task('b', { start: '05.12.2026', due: '2026-02-30' })
      ],
      null
    )
    const range = ganttRange(rows, '2026-12-01')
    expect(range.from).toBe('2026-11-28')
  })

  it('arrows join a predecessor to the task waiting on it', () => {
    const rows = ganttRows(
      [
        task('a', { start: '2026-12-07', due: '2026-12-08' }),
        task('b', { start: '2026-12-09', due: '2026-12-10', dependencies: ['a', 'gone'] })
      ],
      null
    )
    expect(dependencyLinks(rows)).toEqual([{ from: 0, to: 1 }])
  })

  it('months split the axis', () => {
    const spans = monthSpans('2026-11-29', 5, 'ru')
    expect(spans.map((span) => [span.start, span.length])).toEqual([
      [0, 2],
      [2, 3]
    ])
    expect(spans[1].label).toMatch(/декабр/i)
  })
})
