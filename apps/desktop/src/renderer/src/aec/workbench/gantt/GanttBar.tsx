// One task on the Gantt chart (tasks T102 and T140): a milestone's diamond or a bar with its
// edges, which stretch it, and the circle an arrow is drawn from.

import { cn } from '../../../donor/lib/utils'

import type { WorkbenchT } from '../i18n'

import { daysBetween, type DragKind, type GanttRow } from './gantt-pure'

export const BAR = 20
/** An edge is caught inside the bar and a little outside it, so that a bar of one day on a
 *  small scale can still be stretched (T161). */
const EDGE = 10
const OUTSIDE = 4

export function GanttBar({
  row,
  middle,
  start,
  due,
  day,
  x,
  color,
  overdue,
  planned,
  locked,
  moving,
  shown,
  t,
  onGrab
}: {
  row: GanttRow
  /** The middle of the task's row. */
  middle: number
  start: string
  due: string
  /** Pixels a day takes. */
  day: number
  x: (date: string) => number
  color: string
  overdue: boolean
  /** A bar of the draft, not of the cards. */
  planned: boolean
  /** A draft lies over the chart: nothing is dragged. */
  locked: boolean
  moving: boolean
  shown: (date: string) => string
  t: WorkbenchT
  onGrab: (
    event: React.PointerEvent,
    kind: DragKind | 'link',
    row: GanttRow,
    dates: { start: string; due: string }
  ) => void
}): React.JSX.Element {
  const { task } = row
  const label = `${task.title}: ${shown(start)} — ${shown(due)}`
  const grab = (event: React.PointerEvent, kind: DragKind | 'link'): void =>
    onGrab(event, kind, row, { start, due })

  if (row.milestone) {
    const cx = x(due) + day / 2
    const cy = middle
    return (
      <path
        d={`M${cx},${cy - 8} L${cx + 8},${cy} L${cx},${cy + 8} L${cx - 8},${cy} z`}
        fill={color}
        className={cn(overdue && 'stroke-destructive', !locked && 'cursor-grab')}
        strokeWidth={overdue ? 2 : 0}
        data-testid="gantt-milestone"
        data-task={task.id}
        data-due={due}
        onPointerDown={(event) => grab(event, 'move')}
      >
        <title>{label}</title>
      </path>
    )
  }

  const left = x(start) + 1
  const top = middle - BAR / 2
  const span = Math.max((daysBetween(start, due) + 1) * day - 2, 3)
  const edge = Math.min(EDGE, span / 3)
  return (
    <g className="gantt-bar-group">
      {row.was?.start ? (
        <rect
          x={x(row.was.start)}
          y={middle - 2}
          width={(daysBetween(row.was.start, row.was.due || row.was.start) + 1) * day}
          height={4}
          rx={2}
          className="gantt-was"
        />
      ) : null}
      <rect
        x={left}
        y={top}
        width={span}
        height={BAR}
        rx={4}
        fill={color}
        fillOpacity={planned ? 0.55 : 0.9}
        stroke={overdue ? 'var(--destructive, #c47070)' : color}
        strokeWidth={overdue ? 2 : planned ? 1 : 0}
        strokeDasharray={planned ? '4 3' : undefined}
        className={cn(!locked && 'cursor-grab')}
        data-testid="gantt-bar"
        data-task={task.id}
        data-start={start}
        data-due={due}
        data-overdue={overdue ? '1' : undefined}
        onPointerDown={(event) => grab(event, 'move')}
      >
        <title>{label}</title>
      </rect>
      {task.progress > 0 ? (
        <rect
          x={left}
          y={top + BAR - 3}
          width={(span * Math.min(task.progress, 100)) / 100}
          height={3}
          rx={1.5}
          className="fill-foreground/50 pointer-events-none"
        />
      ) : null}
      {locked ? null : (
        <>
          {span > 16
            ? [left + 4, left + span - 4].map((at) => (
                <line
                  key={at}
                  x1={at}
                  x2={at}
                  y1={top + 5}
                  y2={top + BAR - 5}
                  className="gantt-grip"
                />
              ))
            : null}
          <rect
            x={left - OUTSIDE}
            y={top}
            width={edge + OUTSIDE}
            height={BAR}
            className="gantt-edge"
            data-testid="gantt-bar-start"
            data-task={task.id}
            onPointerDown={(event) => grab(event, 'start')}
          >
            <title>{t('gantt.stretchStart')}</title>
          </rect>
          <rect
            x={left + span - edge}
            y={top}
            width={edge + OUTSIDE}
            height={BAR}
            className="gantt-edge"
            data-testid="gantt-bar-end"
            data-task={task.id}
            onPointerDown={(event) => grab(event, 'end')}
          >
            <title>{t('gantt.stretchEnd')}</title>
          </rect>
          <circle
            cx={left + span + 9}
            cy={middle}
            r={5}
            className="gantt-link-handle"
            data-testid="gantt-link-handle"
            data-task={task.id}
            onPointerDown={(event) => grab(event, 'link')}
          >
            <title>{t('gantt.linkHint')}</title>
          </circle>
        </>
      )}
      {moving ? (
        <text x={left + span + 20} y={middle + 4} className="gantt-live">
          {`${shown(start)} — ${shown(due)}`}
        </text>
      ) : null}
    </g>
  )
}
