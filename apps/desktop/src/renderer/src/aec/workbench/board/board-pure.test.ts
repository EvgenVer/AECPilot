// Task T101: the board's rules — which card stands where, and the column edits.

import { describe, expect, it } from 'vitest'

import type { Board, ProjectTask } from '../../../../../shared/workbench'
import { dueState } from '../use-workbench'

import { addColumn, columnId, initials, layoutBoard, moveColumn, updateColumn } from './board-pure'

const BOARD: Board = {
  columns: [
    { id: 'todo', label: 'К работе', color: '#888', icon: '', complete: false, hidden: false },
    { id: 'review', label: 'На проверку', color: '#b80', icon: '', complete: false, hidden: true },
    { id: 'done', label: 'Готово', color: '#7b8', icon: '', complete: true, hidden: false }
  ]
}

function task(id: string, patch: Partial<ProjectTask> = {}): ProjectTask {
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
    ...patch
  }
}

describe('board layout', () => {
  it('puts cards in their columns, a card of a hidden or unknown column in the first', () => {
    const views = layoutBoard(BOARD, [
      task('a', { status: 'done' }),
      task('b', { status: 'review' }),
      task('c', { status: 'на согласовании' }),
      task('d', { due: '2026-12-01' }),
      task('e', { due: '2026-11-30', priority: 'low' })
    ])
    expect(views.map((view) => view.column.id)).toEqual(['todo', 'done'])
    expect(views[0].tasks.map((one) => one.id)).toEqual(['e', 'd', 'b', 'c'])
    expect(views[1].tasks.map((one) => one.id)).toEqual(['a'])
  })

  it('adds, renames, recolours, moves and hides columns', () => {
    let board = addColumn(BOARD, '  На согласовании ')
    expect(board.columns.at(-1)).toMatchObject({ id: 'на-согласовании', label: 'На согласовании' })
    expect(addColumn(BOARD, '   ')).toBe(BOARD)
    board = updateColumn(board, 'todo', { label: '', color: '#f00', id: 'x' })
    expect(board.columns[0]).toMatchObject({ id: 'todo', label: 'К работе', color: '#f00' })
    board = moveColumn(board, 'done', -1)
    expect(board.columns.map((column) => column.id)).toEqual([
      'todo',
      'done',
      'review',
      'на-согласовании'
    ])
    expect(moveColumn(board, 'todo', -1)).toBe(board)
    expect(columnId('Готово', ['готово', 'готово-2'])).toBe('готово-3')
  })

  it('reads due dates and initials', () => {
    expect(dueState('2026-11-27', false, '2026-11-28')).toBe('overdue')
    expect(dueState('2026-12-01', false, '2026-11-28')).toBe('soon')
    expect(dueState('2026-12-20', false, '2026-11-28')).toBeNull()
    expect(dueState('2026-11-27', true, '2026-11-28')).toBeNull()
    expect(initials('Иван Петров')).toBe('ИП')
    expect(initials('ольга')).toBe('ОЛ')
  })
})
