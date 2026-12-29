// The table to the left of the timeline (task T160, UR88): its head, whose columns are
// widened by their edges and carried by their names, and its rows, whose cells are the
// fields of the cards. The name of the task stays in view while the other columns scroll.

import { Popover } from 'radix-ui'
import { useEffect, useRef, useState } from 'react'

import { Codicon } from '../../../donor/components/ui/codicon'
import { Button } from '../../../donor/components/ui/button'
import { cn } from '../../../donor/lib/utils'
import type { PlanDraft, WorkbenchSnapshot } from '../../../../../shared/workbench'
import type { WorkbenchT } from '../i18n'

import { Cell, TextEditor, type CellActions } from './cells'
import type { GanttRow } from './gantt-pure'
import type { ColumnId, PlacedColumn } from './table-pure'
import type { RowPlaces } from './use-row-heights'
import type { GanttTable } from './use-table'

const NAMES: Record<ColumnId, string> = {
  title: 'gantt.task',
  assignee: 'gantt.assignee',
  start: 'start',
  due: 'due',
  duration: 'gantt.duration',
  status: 'status',
  priority: 'priority',
  progress: 'gantt.progress',
  effort: 'effort',
  type: 'type',
  tags: 'tags'
}

/** Which columns the table shows. */
export function ColumnsMenu({
  table,
  t,
  onReset
}: {
  table: GanttTable
  t: WorkbenchT
  onReset: () => void
}): React.JSX.Element {
  return (
    <Popover.Root>
      <Popover.Trigger asChild>
        <Button size="sm" variant="outline" data-testid="gantt-columns">
          {t('columns')}
        </Button>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content
          align="end"
          sideOffset={4}
          className="workbench-popover"
          data-testid="gantt-columns-menu"
        >
          {table.layout.order
            .filter((id) => id !== 'title')
            .map((id) => (
              <label key={id} className="workbench-check">
                <input
                  type="checkbox"
                  checked={table.layout.shown.includes(id)}
                  data-column={id}
                  onChange={() => table.toggle(id)}
                />
                {t(NAMES[id])}
              </label>
            ))}
          <button type="button" className="workbench-link" onClick={onReset}>
            {t('gantt.resetView')}
          </button>
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  )
}

function Edge({
  column,
  table,
  t,
  head
}: {
  column: PlacedColumn
  table: GanttTable
  t: WorkbenchT
  head: boolean
}): React.JSX.Element {
  const name = t(NAMES[column.id])
  return (
    <div
      role="separator"
      aria-orientation="vertical"
      aria-label={`${name}: ${t('gantt.resize')}`}
      aria-valuenow={column.width}
      title={t('gantt.resize')}
      tabIndex={head ? 0 : -1}
      className="gantt-resize"
      style={{ left: column.width - 8 + (column.id === 'title' ? table.offset : column.left) }}
      data-pinned={column.id === 'title' ? '' : undefined}
      data-testid={head ? 'gantt-resize' : 'gantt-resize-row'}
      data-column={column.id}
      onPointerDown={(event) => table.resize(column.id, event)}
      onDoubleClick={() => table.fit(column.id)}
      onKeyDown={(event) => {
        const by = event.key === 'ArrowLeft' ? -16 : event.key === 'ArrowRight' ? 16 : 0
        if (!by) return
        event.preventDefault()
        table.resizeBy(column.id, by)
      }}
    />
  )
}

/** A cell's place; the name is held at the left side of a scrolled table. */
const place = (column: PlacedColumn, table: GanttTable): React.CSSProperties => ({
  width: column.width,
  ...(column.id === 'title' ? { transform: `translateX(${table.offset}px)` } : {})
})

function Columns({
  table,
  children
}: {
  table: GanttTable
  children: React.ReactNode
}): React.JSX.Element {
  return (
    <div className="gantt-clip" style={{ width: table.pane }}>
      <div
        className="relative h-full"
        data-table-columns=""
        style={{ width: table.total, transform: `translateX(${-table.offset}px)` }}
      >
        {children}
        {/* Edges last: they lie over the cells. */}
      </div>
    </div>
  )
}

export function TableHead({
  table,
  t,
  onSort
}: {
  table: GanttTable
  t: WorkbenchT
  onSort: () => void
}): React.JSX.Element {
  return (
    <div className="gantt-titles gantt-titles-head" style={{ width: table.pane }}>
      <Columns table={table}>
        <div className="flex h-full items-end">
          {table.columns.map((column) => (
            <div
              key={column.id}
              className={cn('gantt-cell gantt-head-cell', column.id === 'title' && 'gantt-pinned')}
              style={place(column, table)}
              title={column.id === 'title' ? undefined : t('gantt.carry')}
              data-testid="gantt-column"
              data-column={column.id}
              onPointerDown={(event) => table.carry(column.id, event)}
            >
              <span className="truncate">{t(NAMES[column.id])}</span>
              {column.id === 'title' ? (
                <button
                  type="button"
                  className="workbench-link ml-auto"
                  title={t('gantt.sortHint')}
                  data-testid="gantt-sort"
                  onClick={onSort}
                >
                  {t('gantt.sort')}
                </button>
              ) : null}
            </div>
          ))}
        </div>
        {table.columns.map((column) => (
          <Edge key={column.id} column={column} table={table} t={t} head />
        ))}
      </Columns>
    </div>
  )
}

export function TableRows({
  table,
  rows,
  places,
  snapshot,
  draft,
  list,
  t,
  actions,
  onOpen,
  onCarry
}: {
  table: GanttTable
  rows: readonly GanttRow[]
  places: RowPlaces
  snapshot: WorkbenchSnapshot
  draft: PlanDraft | null
  list: React.RefObject<HTMLDivElement | null>
  t: WorkbenchT
  actions: CellActions
  onOpen: (id: string) => void
  /** The name is dragged towards the timeline. */
  onCarry: (event: React.PointerEvent, row: GanttRow) => void
}): React.JSX.Element {
  const [renaming, setRenaming] = useState<string | null>(null)
  const bar = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (bar.current) bar.current.scrollLeft = table.offset
  }, [table.offset])
  const colors = new Map(snapshot.board.columns.map((one) => [one.id, one.color]))
  const unplaced = new Map((draft?.unplaced ?? []).map((one) => [one.taskId, one.reason]))

  const name = (row: GanttRow): React.JSX.Element => {
    const { task } = row
    if (renaming === task.id) {
      return (
        <TextEditor
          value={task.title}
          label={t('title_')}
          testId="gantt-title-input"
          onDone={(title) => {
            setRenaming(null)
            if (title) void actions.save(task, { title })
          }}
        />
      )
    }
    return (
      <>
        <button
          type="button"
          className={cn('gantt-title', !draft && 'cursor-grab')}
          title={task.title}
          data-testid="gantt-title"
          onClick={() => onOpen(task.id)}
          onKeyDown={(event) => {
            if (event.key === 'F2' && !draft) setRenaming(task.id)
          }}
          onPointerDown={(event) => onCarry(event, row)}
        >
          <span data-grow="">{task.title}</span>
        </button>
        {unplaced.has(task.id) ? (
          <span className="gantt-flag gantt-flag-warn" data-testid="gantt-row-reason">
            {t(`gantt.reason.${unplaced.get(task.id)}`)}
          </span>
        ) : !row.start ? (
          <span className="gantt-flag" data-testid="gantt-no-dates">
            {t('gantt.noDates')}
          </span>
        ) : !task.due && !draft ? (
          <span className="gantt-flag" data-testid="gantt-no-due">
            {t('gantt.noDue')}
          </span>
        ) : null}
        {draft ? null : (
          <button
            type="button"
            className="gantt-rename"
            title={t('gantt.rename')}
            aria-label={`${t('gantt.rename')}: ${task.title}`}
            data-testid="gantt-rename"
            onClick={() => setRenaming(task.id)}
          >
            <Codicon name="edit" size="0.8125rem" />
          </button>
        )}
      </>
    )
  }

  return (
    <div className="gantt-titles" style={{ width: table.pane }}>
      <div ref={list}>
        <Columns table={table}>
          {rows.map((row, i) => (
            <div
              key={row.task.id}
              className="gantt-title-row"
              style={{ height: places.heights[i] }}
              data-table-row=""
              data-testid="gantt-row"
              data-task={row.task.id}
            >
              {table.columns.map((column) => (
                <div
                  key={column.id}
                  className={cn('gantt-cell', column.id === 'title' && 'gantt-pinned')}
                  style={place(column, table)}
                  data-cell={column.id}
                  onFocus={() => table.reveal(column.id)}
                >
                  {column.id === 'title' ? (
                    <>
                      <span
                        className="size-2 shrink-0 rounded-full"
                        style={{ backgroundColor: colors.get(row.task.status) ?? '#8a94a0' }}
                        aria-hidden
                      />
                      {name(row)}
                    </>
                  ) : (
                    <Cell
                      column={column.id}
                      row={row}
                      snapshot={snapshot}
                      locked={!!draft}
                      t={t}
                      actions={actions}
                    />
                  )}
                </div>
              ))}
            </div>
          ))}
          {table.columns.map((column) => (
            <Edge key={column.id} column={column} table={table} t={t} head={false} />
          ))}
        </Columns>
      </div>
      {table.total > table.pane ? (
        <div
          ref={bar}
          className="gantt-table-scroll"
          data-testid="gantt-table-scroll"
          onScroll={(event) => table.scrollTo(event.currentTarget.scrollLeft)}
        >
          <div style={{ width: table.total, height: 1 }} />
        </div>
      ) : null}
    </div>
  )
}
