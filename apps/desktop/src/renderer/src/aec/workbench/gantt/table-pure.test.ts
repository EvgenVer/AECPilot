import { describe, expect, it } from 'vitest'

import {
  carryColumn,
  DEFAULT_LAYOUT,
  dueAfter,
  editedDates,
  parseLayout,
  placeColumns
} from './table-pure'

const ids = (layout: typeof DEFAULT_LAYOUT): string[] => placeColumns(layout).map((one) => one.id)

describe('the table beside the timeline', () => {
  it('reads what was kept and repairs what cannot be', () => {
    expect(parseLayout(null)).toEqual(DEFAULT_LAYOUT)
    expect(parseLayout('{')).toEqual(DEFAULT_LAYOUT)
    const kept = parseLayout(
      JSON.stringify({ order: ['due', 'gone', 'title'], shown: ['due'], widths: { due: 5 } })
    )
    expect(kept.order.slice(0, 2)).toEqual(['title', 'due'])
    expect(kept.order).toHaveLength(DEFAULT_LAYOUT.order.length)
    expect(kept.shown).toEqual(['title', 'due'])
    expect(kept.widths.due).toBe(64)
    expect(kept.widths.title).toBe(DEFAULT_LAYOUT.widths.title)
  })

  it('carries a column past the middle of its neighbour and back, never before the name', () => {
    // title 0–300, assignee 300–430, start 430–568, due 568–706
    expect(carryColumn(DEFAULT_LAYOUT, 'assignee', 498)).toBe(DEFAULT_LAYOUT)
    const moved = carryColumn(DEFAULT_LAYOUT, 'assignee', 500)
    expect(ids(moved)).toEqual(['title', 'start', 'assignee', 'due'])
    expect(carryColumn(moved, 'assignee', 500)).toBe(moved)
    expect(ids(carryColumn(moved, 'assignee', 340))).toEqual(['title', 'assignee', 'start', 'due'])
    expect(carryColumn(DEFAULT_LAYOUT, 'assignee', 10)).toBe(DEFAULT_LAYOUT)
    expect(carryColumn(DEFAULT_LAYOUT, 'title', 600)).toBe(DEFAULT_LAYOUT)
  })

  it('keeps a hidden column in its place among the shown ones', () => {
    const wide = { ...DEFAULT_LAYOUT, shown: ['title', 'due', 'tags'] as never }
    expect(ids(carryColumn(wide, 'tags', 310))).toEqual(['title', 'tags', 'due'])
  })
})

describe('dates typed into a cell', () => {
  const now = { start: '2026-12-14', due: '2026-12-16' }

  it('changes one end, or moves the task when the ends would cross', () => {
    expect(editedDates(now, 'start', '2026-12-15', 1)).toEqual({
      start: '2026-12-15',
      due: now.due
    })
    expect(editedDates(now, 'start', '2026-12-20', 1)).toEqual({
      start: '2026-12-20',
      due: '2026-12-22'
    })
    expect(editedDates(now, 'due', '2026-12-10', 1)).toEqual({
      start: '2026-12-08',
      due: '2026-12-10'
    })
  })

  it('gives a task without dates its length and lets a date be cleared', () => {
    // 2026-12-18 is a Friday: two working days end on Monday.
    expect(editedDates({ start: '', due: '' }, 'start', '2026-12-18', 2)).toEqual({
      start: '2026-12-18',
      due: '2026-12-21'
    })
    expect(editedDates({ start: '', due: '' }, 'due', '2026-12-18', 2)).toEqual({
      start: '',
      due: '2026-12-18'
    })
    expect(editedDates(now, 'due', '', 1)).toEqual({ start: now.start, due: '' })
  })

  it('counts a duration the way the bar shows it', () => {
    expect(dueAfter('2026-12-14', 3)).toBe('2026-12-16')
    expect(dueAfter('2026-12-14', 0)).toBe('2026-12-14')
  })
})
