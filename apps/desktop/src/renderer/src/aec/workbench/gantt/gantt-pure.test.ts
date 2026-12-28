import { describe, expect, it } from 'vitest'

import type { PlanDraft, ProjectTask } from '../../../../../shared/workbench'

import {
  clampDay,
  clampWindow,
  defaultSpan,
  dependencyLinks,
  dragDates,
  ganttRange,
  ganttRows,
  keepOrder,
  monthSpans,
  scrollKeeping,
  stepOf,
  wheelFactor
} from './gantt-pure'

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
  it('rows go by start date, undated last; a due-only task is a day long', () => {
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
    expect(rows[1]).toMatchObject({ start: '2026-12-08', due: '2026-12-08', milestone: false })
  })

  it('a click puts a task without dates on the chart for its effort, over a weekend', () => {
    const none = { start: '', due: '' }
    const friday = '2026-12-11'
    expect(defaultSpan({ type: 'task' })).toBe(1)
    expect(defaultSpan({ type: 'task', timeEstimate: 17 })).toBe(3)
    expect(defaultSpan({ type: 'milestone', timeEstimate: 17 })).toBe(1)
    expect(dragDates('place', none, friday, friday, 1)).toEqual({ start: friday, due: friday })
    expect(dragDates('place', none, friday, friday, 3)).toEqual({
      start: friday,
      due: '2026-12-15'
    })
    expect(dragDates('drop', none, '2026-12-01', friday, 1).start).toBe(friday)
  })

  it('a bar drawn on an empty row goes from edge to edge, in either direction', () => {
    const drawn = { start: '2026-12-08', due: '2026-12-11' }
    expect(dragDates('place', null, '2026-12-08', '2026-12-11', 1)).toEqual(drawn)
    expect(dragDates('place', null, '2026-12-11', '2026-12-08', 1)).toEqual(drawn)
  })

  it('a bar moves whole and stretches by one edge, never past the other', () => {
    const bar = { start: '2026-12-08', due: '2026-12-10' }
    expect(dragDates('move', bar, '2026-12-09', '2026-12-11', 1)).toEqual({
      start: '2026-12-10',
      due: '2026-12-12'
    })
    expect(dragDates('end', bar, '2026-12-10', '2026-12-14', 1).due).toBe('2026-12-14')
    expect(dragDates('end', bar, '2026-12-10', '2026-12-01', 1).due).toBe(bar.start)
    expect(dragDates('start', bar, '2026-12-08', '2026-12-07', 1).start).toBe('2026-12-07')
    expect(dragDates('start', bar, '2026-12-08', '2026-12-20', 1).start).toBe(bar.due)
    expect(dragDates('drop', bar, '2026-11-01', '2026-12-21', 1)).toEqual({
      start: '2026-12-21',
      due: '2026-12-23'
    })
  })

  it('rows keep their places when a task gets dates; a new task goes last', () => {
    const before = ganttRows([task('a', { start: '2026-12-07' }), task('b')], null)
    const after = ganttRows(
      [task('a', { start: '2026-12-07' }), task('b', { start: '2026-12-01' }), task('c')],
      null
    )
    const ids = keepOrder(
      after,
      before.map((row) => row.task.id)
    ).map((row) => row.task.id)
    expect(ids).toEqual(['a', 'b', 'c'])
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

  it('the wheel scales both ways by the same step and stays within bounds', () => {
    expect(wheelFactor(-100)).toBeGreaterThan(1)
    expect(wheelFactor(-100) * wheelFactor(100)).toBeCloseTo(1)
    // Three lines of a mouse that counts in lines are about one notch.
    expect(wheelFactor(-3, 1)).toBeCloseTo(wheelFactor(-100), 1)
    expect([clampDay(0.1), clampDay(500)]).toEqual([2, 90])
    expect([clampWindow(0.1), clampWindow(9), clampWindow(0.8000001)]).toEqual([0.5, 1.5, 0.8])
    expect([28, 12, 4].map(stepOf)).toEqual(['day', 'week', 'month'])
  })

  it('the day under the pointer stays under it when the scale changes', () => {
    const scroll = scrollKeeping(560, 200, 28, 14)
    expect((scroll + 200) / 14).toBeCloseTo((560 + 200) / 28)
  })
})
