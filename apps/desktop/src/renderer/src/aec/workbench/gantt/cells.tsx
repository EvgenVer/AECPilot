// The cells of the Gantt table (task T160, UR88): each shows a field of the card and changes
// it in place. A text is read whole, on as many lines as it takes, and becomes a field on a
// click; Enter or leaving it saves, Escape leaves the card as it was.

import { useEffect, useRef, useState } from 'react'

import type { ProjectTask, TaskPatch, WorkbenchSnapshot } from '../../../../../shared/workbench'
import { DateField } from '../DateField'
import type { WorkbenchT } from '../i18n'

import { AssigneeMenu } from './AssigneeMenu'
import { daysBetween, defaultSpan, type GanttRow } from './gantt-pure'
import { dueAfter, editedDates, type ColumnId } from './table-pure'

const PRIORITIES = ['critical', 'high', 'medium', 'low'] as const
const TYPES = ['task', 'milestone', 'subtask'] as const

export interface CellActions {
  save: (task: ProjectTask, patch: TaskPatch) => void
  /** Through the chart's own move: the tasks waiting on this one follow. */
  dates: (task: ProjectTask, dates: { start: string; due: string }) => void
  people: () => void
}

/** The field a text turns into. */
export function TextEditor({
  value,
  label,
  testId,
  onDone
}: {
  value: string
  label: string
  testId: string
  /** The new text, or null when it is left as it was. */
  onDone: (value: string | null) => void
}): React.JSX.Element {
  const field = useRef<HTMLInputElement>(null)
  const dropped = useRef(false)
  useEffect(() => field.current?.select(), [])
  return (
    <input
      ref={field}
      className="gantt-field"
      aria-label={label}
      data-testid={testId}
      defaultValue={value}
      onKeyDown={(event) => {
        if (event.key === 'Escape') dropped.current = true
        if (event.key === 'Escape' || event.key === 'Enter') event.currentTarget.blur()
      }}
      onBlur={(event) => {
        const next = event.currentTarget.value.trim()
        onDone(dropped.current || next === value ? null : next)
      }}
    />
  )
}

function NumberCell({
  value,
  label,
  testId,
  min,
  max,
  step,
  disabled,
  onSave
}: {
  value: number | undefined
  label: string
  testId: string
  min: number
  max?: number
  step?: number
  disabled: boolean
  onSave: (value: number | undefined) => void
}): React.JSX.Element {
  return (
    <input
      key={value}
      className="gantt-field"
      type="number"
      aria-label={label}
      data-testid={testId}
      min={min}
      max={max}
      step={step}
      disabled={disabled}
      defaultValue={value ?? ''}
      onKeyDown={(event) => {
        if (event.key === 'Escape') event.currentTarget.value = String(value ?? '')
        if (event.key === 'Escape' || event.key === 'Enter') event.currentTarget.blur()
      }}
      onBlur={(event) => {
        const raw = event.currentTarget.value
        const next = raw === '' ? undefined : Number(raw)
        if (event.currentTarget.validity.badInput || (next !== undefined && next < min)) {
          event.currentTarget.value = String(value ?? '')
        } else if (next !== value) {
          onSave(next === undefined || max === undefined ? next : Math.min(next, max))
        }
      }}
    />
  )
}

function TagsCell({
  task,
  disabled,
  t,
  onSave
}: {
  task: ProjectTask
  disabled: boolean
  t: WorkbenchT
  onSave: (tags: string[]) => void
}): React.JSX.Element {
  const [editing, setEditing] = useState(false)
  const text = task.tags.join(', ')
  if (editing) {
    return (
      <TextEditor
        value={text}
        label={t('tags')}
        testId="gantt-tags-input"
        onDone={(next) => {
          setEditing(false)
          if (next === null) return
          onSave(
            next
              .split(',')
              .map((tag) => tag.trim())
              .filter(Boolean)
          )
        }}
      />
    )
  }
  return (
    <button
      type="button"
      className="gantt-text"
      disabled={disabled}
      aria-label={`${t('tags')}: ${text || '—'}`}
      data-testid="gantt-tags"
      onClick={() => setEditing(true)}
    >
      <span data-grow="">{text || '—'}</span>
    </button>
  )
}

export function Cell({
  column,
  row,
  snapshot,
  locked,
  t,
  actions
}: {
  column: Exclude<ColumnId, 'title'>
  row: GanttRow
  snapshot: WorkbenchSnapshot
  /** A plan draft lies over the chart: its dates are shown and nothing is edited. */
  locked: boolean
  t: WorkbenchT
  actions: CellActions
}): React.JSX.Element {
  const { task } = row
  const own = locked ? { start: row.start, due: row.due } : { start: task.start, due: task.due }
  switch (column) {
    case 'assignee':
      return (
        <AssigneeMenu
          task={task}
          draftPerson={row.draftPerson}
          people={snapshot.people}
          disabled={locked}
          t={t}
          onChange={(assignees) => actions.save(task, { assignees })}
          onAddPeople={actions.people}
        />
      )
    case 'start':
    case 'due':
      return (
        <DateField
          className="gantt-field"
          aria-label={t(column)}
          data-testid={`gantt-cell-${column}`}
          data-empty={own[column] ? undefined : ''}
          disabled={locked}
          value={own[column]}
          onSave={(value) =>
            actions.dates(task, editedDates(own, column, value, defaultSpan(task)))
          }
        />
      )
    case 'duration':
      // A milestone is a day, not a stretch of them.
      if (row.milestone || !row.start) return <span className="gantt-none">—</span>
      return (
        <NumberCell
          value={daysBetween(row.start, row.due) + 1}
          label={t('gantt.duration')}
          testId="gantt-cell-duration"
          min={1}
          disabled={locked}
          onSave={(days) =>
            days && actions.dates(task, { start: row.start, due: dueAfter(row.start, days) })
          }
        />
      )
    case 'status':
      return (
        <select
          className="gantt-field"
          aria-label={t('status')}
          data-testid="gantt-cell-status"
          disabled={locked}
          value={task.status}
          onChange={(event) => actions.save(task, { status: event.target.value })}
        >
          {snapshot.board.columns.map((one) => (
            <option key={one.id} value={one.id}>
              {one.label}
            </option>
          ))}
        </select>
      )
    case 'priority':
      return (
        <select
          className="gantt-field"
          aria-label={t('priority')}
          data-testid="gantt-cell-priority"
          disabled={locked}
          value={task.priority}
          onChange={(event) => actions.save(task, { priority: event.target.value })}
        >
          {PRIORITIES.map((one) => (
            <option key={one} value={one}>
              {t(`priorities.${one}`)}
            </option>
          ))}
        </select>
      )
    case 'type':
      return (
        <select
          className="gantt-field"
          aria-label={t('type')}
          data-testid="gantt-cell-type"
          disabled={locked}
          value={task.type}
          onChange={(event) => {
            const type = TYPES.find((one) => one === event.target.value)
            if (type) actions.save(task, { type })
          }}
        >
          {TYPES.map((one) => (
            <option key={one} value={one}>
              {t(`types.${one}`)}
            </option>
          ))}
        </select>
      )
    case 'progress':
      return (
        <NumberCell
          value={task.progress}
          label={`${t('progress')}, %`}
          testId="gantt-cell-progress"
          min={0}
          max={100}
          disabled={locked}
          onSave={(progress) => actions.save(task, { progress: progress ?? 0 })}
        />
      )
    case 'effort':
      return (
        <NumberCell
          value={task.timeEstimate}
          label={t('effort')}
          testId="gantt-cell-effort"
          min={0}
          step={0.5}
          disabled={locked}
          onSave={(timeEstimate) => actions.save(task, { timeEstimate })}
        />
      )
    case 'tags':
      return (
        <TagsCell
          task={task}
          disabled={locked}
          t={t}
          onSave={(tags) => actions.save(task, { tags })}
        />
      )
  }
}
