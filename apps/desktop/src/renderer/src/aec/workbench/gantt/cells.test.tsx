// @vitest-environment jsdom
// Review of 0.4: what a cell shows after a save that was refused or changed nothing.
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import type { ProjectTask, WorkbenchSnapshot } from '../../../../../shared/workbench'
import { DateField } from '../DateField'
import type { WorkbenchT } from '../i18n'

import { Cell, TextEditor, type CellActions } from './cells'
import { editedDates, type ColumnId } from './table-pure'

afterEach(cleanup)

const t = ((key: string) => key) as unknown as WorkbenchT
const task = {
  id: 'a',
  title: 'Плита',
  type: 'task',
  start: '2026-12-01',
  due: '2026-12-05',
  progress: 100,
  tags: []
} as unknown as ProjectTask

function cell(column: Exclude<ColumnId, 'title'>, saved: boolean) {
  const actions = {
    save: vi.fn(() => Promise.resolve(saved)),
    dates: vi.fn(() => Promise.resolve(saved)),
    people: vi.fn()
  } satisfies CellActions
  render(
    <Cell
      column={column}
      row={{ task, start: task.start, due: task.due, milestone: false }}
      snapshot={
        { people: [], board: { columns: [] }, tasks: [task] } as unknown as WorkbenchSnapshot
      }
      locked={false}
      t={t}
      actions={actions}
    />
  )
  const input = screen.getByTestId<HTMLInputElement>(`gantt-cell-${column}`)
  const type = (value: string): void => {
    fireEvent.change(input, { target: { value } })
    fireEvent.blur(input)
  }
  return { actions, input, type }
}

describe('Gantt cells', () => {
  it('a number over the limit goes back to the value the card has', () => {
    const { actions, input, type } = cell('progress', true)
    type('150')
    expect(actions.save).not.toHaveBeenCalled()
    expect(input.value).toBe('100')
  })

  it('a cleared duration keeps the old one, a cleared progress is zero', () => {
    const duration = cell('duration', true)
    duration.type('')
    expect(duration.actions.dates).not.toHaveBeenCalled()
    expect(duration.input.value).toBe('5')

    const progress = cell('progress', true)
    progress.type('')
    expect(progress.actions.save).toHaveBeenCalledWith(task, { progress: 0 })
  })

  it('a refused save does not stay on screen', async () => {
    const { actions, input, type } = cell('duration', false)
    type('9')
    expect(actions.dates).toHaveBeenCalled()
    await waitFor(() => expect(input.value).toBe('5'))
  })

  it('a refused date does not stay on screen', async () => {
    render(<DateField data-testid="day" value="2026-12-01" onSave={() => Promise.resolve(false)} />)
    const input = screen.getByTestId<HTMLInputElement>('day')
    fireEvent.change(input, { target: { value: '2026-12-09' } })
    await waitFor(() => expect(input.value).toBe('2026-12-01'))
  })

  it('a date written by hand is not erased by leaving the field', () => {
    const onSave = vi.fn(() => Promise.resolve(true))
    render(<DateField data-testid="day" value="10.12.2026" onSave={onSave} />)
    fireEvent.blur(screen.getByTestId('day'))
    expect(onSave).not.toHaveBeenCalled()
    expect(
      editedDates({ start: '2026-12-01', due: '10.12.2026' }, 'start', '2026-12-03', 1)
    ).toEqual({ start: '2026-12-03', due: '10.12.2026' })
  })

  it('an untouched name does not undo a rename made meanwhile', () => {
    const onDone = vi.fn()
    const field = (value: string): React.JSX.Element => (
      <TextEditor value={value} label="x" testId="name" onDone={onDone} />
    )
    const { rerender } = render(field('Плита'))
    rerender(field('Плита П1'))
    // The browser keeps what stood in the field; React only moves the default.
    fireEvent.change(screen.getByTestId('name'), { target: { value: 'Плита' } })
    fireEvent.blur(screen.getByTestId('name'))
    expect(onDone).toHaveBeenCalledWith(null)
  })
})
