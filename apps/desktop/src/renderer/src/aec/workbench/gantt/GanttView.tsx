// The project's Gantt chart (tasks T102 and T140, UR59): the plan is built here by hand and
// by «Разложить».
//
// Every task has a row. A task without dates is put on the chart by a click on the day it
// starts, by drawing its bar across its row, or by dragging its name onto the timeline; a
// bar is moved by its middle and stretched by its edges; an arrow drawn from a bar's end to
// another row makes that task wait. None of it needs an assignee. To the left is a table of
// the cards' fields, edited in place (T160). Ctrl with the wheel scales the timeline under the
// pointer, anywhere else the whole window; an empty place of the timeline drags it (T161). The main process writes the dates and moves the tasks waiting on the changed one.
// A plan draft — counted by the program for the agent or for «Разложить» — lies over the
// chart until «Применить» or «Отклонить»; meanwhile the bars are not edited.

import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'

import { Button } from '../../../donor/components/ui/button'
import { cn } from '../../../donor/lib/utils'
import type { ProjectTask, WorkbenchSnapshot } from '../../../../../shared/workbench'
import { wouldCreateCycle } from '../../../../../shared/vendor/dotpm/scheduler'
import { AgentEdits } from '../AgentEdits'
import { CardPanel } from '../board/CardPanel'
import { WorkbenchFrame } from '../frame'
import type { WorkbenchT } from '../i18n'
import { PeoplePanel } from '../PeoplePanel'
import { localToday } from '../use-workbench'

import { DraftBar } from './DraftBar'
import { BAR, GanttBar } from './GanttBar'
import {
  addDays,
  clampWindow,
  DAY_STEPS,
  daysBetween,
  defaultSpan,
  dependencyLinks,
  dragDates,
  ganttRange,
  ganttRows,
  isDay,
  isWeekend,
  keepOrder,
  monthSpans,
  scrollKeeping,
  stepOf,
  type DragKind,
  type GanttRow,
  type GanttStep
} from './gantt-pure'
import { OffscreenHints } from './OffscreenHints'
import { PlanPanel } from './PlanPanel'
import { ColumnsMenu, TableHead, TableRows } from './TaskTable'
import { useRowHeights } from './use-row-heights'
import { useTable } from './use-table'
import { useGanttZoom, useWheel } from './use-zoom'

const HEAD = 48
/** The pointer this close to the chart's side scrolls it under a drag. */
const SCROLL_EDGE = 36
/** The pointer rests at the edge this long before the timeline moves: a day beside the edge can
 *  still be aimed at. */
const SCROLL_REST_MS = 450

interface Dates {
  start: string
  due: string
}
type Gesture =
  | { kind: DragKind; id: string; dates: Dates | null }
  | { kind: 'link'; id: string; x: number; y: number; over: string | null }
type Side = 'plan' | 'people' | { task: string } | null

export function GanttView({
  snapshot,
  t,
  locale
}: {
  snapshot: WorkbenchSnapshot
  t: WorkbenchT
  locale: string
}): React.JSX.Element {
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [side, setSide] = useState<Side>(null)
  const [gesture, setGesture] = useState<Gesture | null>(null)
  const [hover, setHover] = useState<{ id: string; date: string } | null>(null)
  /** Dates just dropped, drawn until the snapshot that holds them arrives. */
  const [dropped, setDropped] = useState<(Dates & { id: string; seen: unknown }) | null>(null)
  const scroller = useRef<HTMLDivElement>(null)
  const chart = useRef<SVGSVGElement>(null)
  const list = useRef<HTMLDivElement>(null)
  const { day: DAY, setDay, scale, setScale } = useGanttZoom()
  const empty = snapshot.tasks.length === 0
  const table = useTable(scroller, !empty, scale)

  const draft = snapshot.plan
  const draftId = draft?.id ?? null
  const today = localToday()

  // Rows keep their places while the person works: a task given its first date does not jump
  // away from under the mouse. A new draft, its end and «По датам» sort them again.
  const sorted = useMemo(() => ganttRows(snapshot.tasks, draft), [snapshot.tasks, draft])
  const [order, setOrder] = useState(() => ({ draftId, ids: sorted.map((row) => row.task.id) }))
  if (order.draftId !== draftId) {
    setOrder({ draftId, ids: sorted.map((row) => row.task.id) })
  }
  const rows = useMemo(() => keepOrder(sorted, order.ids), [sorted, order])

  const range = useMemo(
    () => ganttRange(rows, today, Math.max(42, Math.ceil(2600 / DAY)), { before: 14, after: 45 }),
    [rows, today, DAY]
  )
  const links = useMemo(() => dependencyLinks(rows), [rows])
  const short = DAY < 5
  const months = useMemo(
    () => monthSpans(range.from, range.days, locale, short),
    [range, locale, short]
  )
  const people = new Map(snapshot.people.map((person) => [person.id, person]))
  const complete = new Set(snapshot.board.columns.filter((c) => c.complete).map((c) => c.id))
  const statusColor = new Map(snapshot.board.columns.map((c) => [c.id, c.color]))
  const undated = rows.filter((row) => !row.start)
  const width = range.days * DAY
  const places = useRowHeights(
    list,
    rows.map((row) => row.task.id)
  )
  const height = places.total
  const middle = (index: number): number => places.tops[index] + places.heights[index] / 2
  const x = (date: string): number => daysBetween(range.from, date) * DAY
  const shown = (date: string): string =>
    date
      ? new Date(`${date}T00:00:00Z`).toLocaleDateString(locale, {
          day: 'numeric',
          month: 'short',
          timeZone: 'UTC'
        })
      : '—'

  // The same days stay in view when the axis grows to the left or the scale changes; the
  // first time the chart opens at today.
  const view = useRef<{ from: string; day: number } | null>(null)
  /** Where a change of scale puts the timeline: set by whoever changes it. */
  const target = useRef<number | null>(null)
  useLayoutEffect(() => {
    const box = scroller.current
    if (!box) {
      view.current = null
      return
    }
    const before = view.current
    view.current = { from: range.from, day: DAY }
    const shift = before ? daysBetween(range.from, before.from) * DAY : 0
    if (target.current !== null) box.scrollLeft = target.current + shift
    else if (before) box.scrollLeft = (box.scrollLeft / before.day) * DAY + shift
    else box.scrollLeft = (daysBetween(range.from, today) - 2) * DAY
    target.current = null
  }, [range.from, DAY, today, empty])

  /** Another width of a day; the day `at` pixels from the timeline's left side stays put. */
  const zoomTime = (next: number, at?: number): void => {
    const box = scroller.current
    if (!box) return
    const pinned = at ?? (box.clientWidth - table.pane) / 2
    const kept = Math.min(90, Math.max(2, next))
    // The next event may come before this one is drawn: count from what is on screen.
    if (kept !== DAY) target.current = scrollKeeping(box.scrollLeft, pinned, DAY, kept)
    setDay(kept)
  }
  /** The pointer's distance from the visible left side of the timeline, or null off it. */
  const alongTimeline = (event: { clientX: number; clientY: number }): number | null => {
    const edges = scroller.current?.getBoundingClientRect()
    if (!edges) return null
    const at = event.clientX - edges.left - table.pane * scale
    const inside =
      at >= 0 &&
      event.clientX < edges.right &&
      event.clientY > edges.top &&
      event.clientY < edges.bottom
    return inside ? at / scale : null
  }
  useWheel({
    onTime: (event, factor) => {
      const at = alongTimeline(event)
      if (at === null) return false
      zoomTime(DAY * factor, at)
      return true
    },
    onWindow: (factor) => {
      // A notch always changes something, however small the window is drawn.
      const next = clampWindow(scale * factor)
      setScale(next === scale ? scale + (factor > 1 ? 0.01 : -0.01) : next)
    },
    onSide: (event) => {
      const over = event.target instanceof Element && event.target.closest('.gantt-titles')
      const by = event.deltaX || (event.shiftKey ? event.deltaY : 0)
      if (!over || !by || table.total <= table.pane) return false
      table.scrollTo(table.offset + by)
      return true
    }
  })

  /** An empty place of the timeline, or the wheel's button anywhere on it, drags the view. */
  const pan = (event: React.PointerEvent): void => {
    const box = scroller.current
    if (!box || event.defaultPrevented || event.button > 1) return
    if (event.button === 0 && event.target instanceof Element && event.target.closest('button')) {
      return
    }
    const from = { x: event.clientX, y: event.clientY, left: box.scrollLeft, top: box.scrollTop }
    const onMove = (move: PointerEvent): void => {
      box.dataset.panning = ''
      box.scrollLeft = from.left - (move.clientX - from.x) / scale
      box.scrollTop = from.top - (move.clientY - from.y) / scale
    }
    const stop = (): void => {
      delete box.dataset.panning
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', stop)
      window.removeEventListener('pointercancel', stop)
    }
    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', stop)
    window.addEventListener('pointercancel', stop)
  }

  const reveal = (left: number): void => {
    scroller.current?.scrollTo({ left: Math.max(0, left - 2 * DAY) })
  }
  // A new draft is shown from its first day, whatever the chart was looking at.
  useEffect(() => {
    const first = draft?.items.map((item) => item.start).sort()[0]
    if (first && scroller.current) {
      scroller.current.scrollLeft = (daysBetween(range.from, first) - 2) * DAY
    }
    // Only when a draft appears: scrolling by hand is the person's own after that.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [draftId])

  // A drag outlives the render it began in: the agent or the board may change tasks under it,
  // and the days and rows under the pointer are those on screen now.
  const live = useRef({ range, rows, snapshot, places })
  useLayoutEffect(() => {
    live.current = { range, rows, snapshot, places }
  })

  const report = (reply: { ok: boolean; error?: string }): boolean => {
    setError(reply.ok ? null : (reply.error ?? null))
    if (!reply.ok) setNotice(null)
    return reply.ok
  }

  /** False when nothing was saved. */
  const save = async (task: ProjectTask, dates: Dates): Promise<boolean> => {
    if (dates.start === task.start && dates.due === task.due) return false
    // A date the chart cannot read stays in the file and is not drawn.
    const start = isDay(dates.start) ? dates.start : ''
    const due = isDay(dates.due) ? dates.due : ''
    setDropped({ start, due, id: task.id, seen: live.current.snapshot.tasks })
    const reply = await window.aecpilot.tasksMove(task.id, dates.start, dates.due)
    if (!report(reply) || !reply.ok) {
      setDropped(null)
      return false
    }
    const last = due || start
    const saved = last
      ? t('gantt.saved', task.title, shown(start || last), shown(last))
      : `${task.title}: ${t('gantt.noDates')}`
    setNotice(
      reply.value.moved.length
        ? `${saved}. ${t('gantt.movedDependents', reply.value.moved.length)}`
        : saved
    )
    return true
  }

  const link = async (from: string, to: string): Promise<void> => {
    const { tasks } = live.current.snapshot
    const source = tasks.find((one) => one.id === from)
    const target = tasks.find((one) => one.id === to)
    if (!source || !target || from === to || target.dependencies.includes(from)) return
    if (wouldCreateCycle(tasks, to, from)) {
      setNotice(null)
      setError(t('gantt.linkCycle', target.title, source.title))
      return
    }
    const reply = await window.aecpilot.tasksUpdate(to, {
      dependencies: [...target.dependencies, from]
    })
    if (!report(reply)) return
    // The waiting task moves behind the one it waits on, as it does when that one is moved.
    const moved = await window.aecpilot.tasksMove(from, source.start, source.due)
    setNotice(t('gantt.linked', target.title, source.title))
    setError(moved.ok ? null : t('gantt.linkedNotMoved', target.title, moved.error))
  }

  /** Follows the pointer from `event` until it is released; Escape drops the gesture. */
  const begin = (
    event: React.PointerEvent,
    kind: DragKind | 'link',
    task: ProjectTask,
    dates: Dates
  ): void => {
    const box = scroller.current
    const svg = chart.current
    if (draft || event.button !== 0 || !box || !svg) return
    event.preventDefault()
    // The press does not move the focus by itself: a cell still being edited is saved now.
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur()
    const origin = { x: event.clientX, y: event.clientY }
    let pointer = origin
    let moved = false
    let current: Gesture | null = null
    /** Days from the first of the axis, with the part of the day. */
    const daysAt = (clientX: number): number =>
      (clientX - svg.getBoundingClientRect().left) / scale / DAY
    const dateAt = (clientX: number): string =>
      addDays(live.current.range.from, Math.floor(daysAt(clientX)))
    /** Over the timeline itself: not the names, not a panel, not outside the window. */
    const onTimeline = (): boolean => {
      const edges = box.getBoundingClientRect()
      return (
        pointer.x > edges.left + table.pane * scale &&
        pointer.x < edges.right &&
        pointer.y > edges.top &&
        pointer.y < edges.bottom
      )
    }
    const grabbed = dateAt(origin.x)
    const grabbedAt = { from: live.current.range.from, days: daysAt(origin.x) }
    /** The day a bar is dragged to: by whole days from where it was taken, so that an edge
     *  held a little outside the bar does not jump. */
    const draggedTo = (): string => {
      if (kind === 'place' || kind === 'drop') return dateAt(pointer.x)
      const { from } = live.current.range
      const now = daysAt(pointer.x) + daysBetween(grabbedAt.from, from)
      return addDays(grabbed, Math.round(now - grabbedAt.days))
    }
    const span = defaultSpan(task)

    const update = (): void => {
      const plane = svg.getBoundingClientRect()
      if (kind === 'link') {
        const y = (pointer.y - plane.top) / scale
        const over = onTimeline()
          ? (live.current.rows[live.current.places.at(y)]?.task.id ?? null)
          : null
        current = { kind, id: task.id, x: (pointer.x - plane.left) / scale, y, over }
      } else {
        // A name carried from the list lands only once it is over the timeline.
        const landed = kind !== 'drop' || onTimeline()
        current = {
          kind,
          id: task.id,
          dates: landed ? dragDates(kind, dates, grabbed, draggedTo(), span) : null
        }
      }
      setGesture(current)
    }
    const onMove = (next: PointerEvent): void => {
      pointer = { x: next.clientX, y: next.clientY }
      if (!moved && Math.hypot(pointer.x - origin.x, pointer.y - origin.y) < 4) return
      moved = true
      setHover(null)
      update()
    }
    let atEdge = 0
    const timer = setInterval(() => {
      if (!moved) return
      const edges = box.getBoundingClientRect()
      const left = edges.left + table.pane * scale
      let by = 0
      if (pointer.x > edges.right - SCROLL_EDGE) by = 28
      else if (pointer.x < left + SCROLL_EDGE && (kind !== 'drop' || pointer.x > left)) by = -28
      if (!by) {
        atEdge = 0
        return
      }
      atEdge ||= Date.now()
      if (Date.now() - atEdge < SCROLL_REST_MS) return
      box.scrollLeft += by
      update()
    }, 80)
    const stop = (): void => {
      clearInterval(timer)
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', onUp)
      window.removeEventListener('pointercancel', stop)
      window.removeEventListener('keydown', onKey)
      setGesture(null)
    }
    const onUp = (next: PointerEvent): void => {
      pointer = { x: next.clientX, y: next.clientY }
      // A plain click on an empty row puts the task there; on a bar or a name it is no drag.
      if (moved || kind === 'place') update()
      stop()
      if (!current) {
        if (kind !== 'drop' && kind !== 'link') setSide({ task: task.id })
        return
      }
      // Meanwhile the task was deleted or got other dates, or a draft came over the chart:
      // this drag began on something that is no more.
      const now = live.current.snapshot
      const same = now.tasks.find((one) => one.id === task.id)
      if (now.plan || !same || same.start !== task.start || same.due !== task.due) return
      if (current.kind === 'link') {
        if (current.over) void link(task.id, current.over)
      } else if (current.dates) {
        const { start, due } = current.dates
        void save(
          task,
          task.type === 'milestone' && !task.start ? { start: '', due } : { start, due }
        )
      }
    }
    const onKey = (key: KeyboardEvent): void => {
      if (key.key === 'Escape') stop()
    }
    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', onUp)
    window.addEventListener('pointercancel', stop)
    window.addEventListener('keydown', onKey)
  }

  const create = async (): Promise<void> => {
    const reply = await window.aecpilot.tasksCreate({ title: t('newTask') })
    if (report(reply) && reply.ok) setSide({ task: reply.value.id })
  }

  const apply = async (): Promise<void> => {
    if (!draft) return
    const reply = await window.aecpilot.tasksPlanApply(draft.id)
    if (report(reply) && reply.ok) {
      setNotice(
        reply.value.stale.length
          ? t('gantt.appliedStale', reply.value.applied, reply.value.stale.length)
          : t('gantt.applied', reply.value.applied)
      )
    }
  }

  const discard = async (): Promise<void> => {
    if (draft && report(await window.aecpilot.tasksPlanDiscard(draft.id))) setNotice(null)
  }

  /** The dates a row shows now: under the mouse, just dropped, or its own. */
  const datesOf = (row: GanttRow): Dates => {
    const id = row.task.id
    if (gesture && gesture.kind !== 'link' && gesture.id === id && gesture.dates) {
      return gesture.dates
    }
    if (dropped && dropped.id === id && dropped.seen === snapshot.tasks) {
      return { start: dropped.start || dropped.due, due: dropped.due || dropped.start }
    }
    return { start: row.start, due: row.due }
  }
  const openTask =
    side && typeof side === 'object'
      ? snapshot.tasks.find((one) => one.id === side.task)
      : undefined
  const toggle = (panel: 'plan' | 'people'): void =>
    setSide((now) => (now === panel ? null : panel))

  const ghost = (): React.JSX.Element | null => {
    const i = hover && !gesture ? rows.findIndex((row) => row.task.id === hover.id) : -1
    if (!hover || i < 0 || datesOf(rows[i]).start) return null
    const at = dragDates('place', null, hover.date, hover.date, defaultSpan(rows[i].task))
    return (
      <rect
        x={x(at.start) + 1}
        y={middle(i) - BAR / 2}
        width={(daysBetween(at.start, at.due) + 1) * DAY - 2}
        height={BAR}
        rx={4}
        className="gantt-ghost"
        data-testid="gantt-ghost"
      />
    )
  }

  const arrowInHand = (): React.JSX.Element | null => {
    if (gesture?.kind !== 'link') return null
    const i = rows.findIndex((row) => row.task.id === gesture.id)
    const over = rows.findIndex((row) => row.task.id === gesture.over)
    if (i < 0) return null
    return (
      <g className="pointer-events-none">
        {over >= 0 && over !== i ? (
          <rect
            x={0}
            y={places.tops[over]}
            width={width}
            height={places.heights[over]}
            className="gantt-link-target"
          />
        ) : null}
        <path
          d={`M${x(datesOf(rows[i]).due) + DAY},${middle(i)} L${gesture.x},${gesture.y}`}
          className="gantt-link gantt-link-live"
          markerEnd="url(#gantt-arrow)"
        />
      </g>
    )
  }

  return (
    <WorkbenchFrame
      testId="gantt"
      title={t('windowGantt')}
      count={snapshot.tasks.length}
      error={error}
      notice={notice}
      noticeTestId="gantt-notice"
      scale={scale}
      actions={
        <>
          <div className="workbench-segments" role="group" aria-label={t('gantt.scaleLabel')}>
            {(Object.keys(DAY_STEPS) as GanttStep[]).map((one) => (
              <button
                key={one}
                type="button"
                aria-pressed={stepOf(DAY) === one}
                data-testid={`gantt-scale-${one}`}
                title={t('gantt.scaleHint')}
                onClick={() => zoomTime(DAY_STEPS[one])}
              >
                {t(`gantt.scale.${one}`)}
              </button>
            ))}
          </div>
          <div className="workbench-segments" role="group" aria-label={t('gantt.windowScale')}>
            <button
              type="button"
              aria-label={t('gantt.smaller')}
              title={t('gantt.windowScaleHint')}
              data-testid="gantt-smaller"
              onClick={() => setScale(scale - 0.1)}
            >
              −
            </button>
            <button
              type="button"
              title={t('gantt.windowScaleReset')}
              data-testid="gantt-window-scale"
              onClick={() => setScale(1)}
            >
              {Math.round(scale * 100)} %
            </button>
            <button
              type="button"
              aria-label={t('gantt.larger')}
              title={t('gantt.windowScaleHint')}
              data-testid="gantt-larger"
              onClick={() => setScale(scale + 0.1)}
            >
              +
            </button>
          </div>
          <ColumnsMenu
            table={table}
            t={t}
            onReset={() => {
              table.reset()
              setScale(1)
              zoomTime(DAY_STEPS.day)
            }}
          />
          <Button
            size="sm"
            variant="outline"
            onClick={() => scroller.current?.scrollTo({ left: x(today) - 2 * DAY })}
          >
            {t('gantt.today')}
          </Button>
          <AgentEdits t={t} />
          <Button size="sm" variant="outline" onClick={() => toggle('people')}>
            {t('people')}
          </Button>
          <Button
            size="sm"
            variant="outline"
            data-testid="gantt-plan-open"
            onClick={() => toggle('plan')}
          >
            {t('gantt.plan')}
          </Button>
          <Button size="sm" onClick={() => void create()} data-testid="gantt-add">
            {t('addTask')}
          </Button>
        </>
      }
      banner={
        draft ? (
          <DraftBar
            draft={draft}
            titleOf={(id) => snapshot.tasks.find((one) => one.id === id)?.title ?? id}
            reassigned={draft.items.flatMap((item) => {
              const now = snapshot.tasks.find((task) => task.id === item.taskId)?.assignees ?? []
              const own = now.filter((id) => people.has(id))
              return item.personId && own.length && !own.includes(item.personId)
                ? [item.taskId]
                : []
            })}
            finish={shown(draft.finish)}
            t={t}
            onApply={() => void apply()}
            onDiscard={() => void discard()}
          />
        ) : undated.length ? (
          <p className="workbench-hint" data-testid="gantt-undated">
            {t('gantt.undated', undated.length)}
          </p>
        ) : null
      }
      side={
        side === 'plan' && !draft ? (
          <PlanPanel
            people={snapshot.people}
            undated={rows
              .filter((row) => !row.task.due && !complete.has(row.task.status))
              .map((row) => row.task.id)}
            today={today}
            t={t}
            onClose={() => setSide(null)}
            onDone={(message) => {
              setSide(null)
              setError(null)
              setNotice(message)
            }}
            onError={setError}
          />
        ) : side === 'people' ? (
          <PeoplePanel people={snapshot.people} t={t} onClose={() => setSide(null)} />
        ) : openTask ? (
          <CardPanel
            key={openTask.id}
            task={openTask}
            snapshot={snapshot}
            t={t}
            onClose={() => setSide(null)}
          />
        ) : null
      }
    >
      {empty ? (
        <p className="text-muted-foreground p-6 text-sm">{t('gantt.empty')}</p>
      ) : (
        <div ref={scroller} className="gantt-scroller" data-testid="gantt-scroller">
          <div style={{ width: table.pane + width }}>
            <div className="gantt-head" style={{ height: HEAD }}>
              <TableHead
                table={table}
                t={t}
                onSort={() => setOrder({ draftId, ids: sorted.map((row) => row.task.id) })}
              />
              <div
                className="gantt-pan relative shrink-0"
                style={{ width, height: HEAD }}
                aria-hidden
                data-testid="gantt-axis"
                onPointerDown={pan}
                onMouseDown={(event) => event.button === 1 && event.preventDefault()}
              >
                {months.map((month) => (
                  <div
                    key={month.start}
                    className="gantt-month"
                    style={{ left: month.start * DAY, width: month.length * DAY }}
                  >
                    <span style={{ left: table.pane + 6 }}>{month.label}</span>
                  </div>
                ))}
                <svg width={width} height={HEAD}>
                  {Array.from({ length: range.days }, (_, i) => {
                    const date = addDays(range.from, i)
                    const monday = new Date(`${date}T00:00:00Z`).getUTCDay() === 1
                    if (DAY < 3 || (DAY < 18 && !monday)) return null
                    return (
                      <text
                        key={date}
                        x={i * DAY + DAY / 2}
                        y={HEAD - 10}
                        textAnchor="middle"
                        className={cn('gantt-day', date === today && 'gantt-day-today')}
                      >
                        {Number(date.slice(8))}
                      </text>
                    )
                  })}
                </svg>
              </div>
            </div>
            <div className="flex">
              <TableRows
                table={table}
                rows={rows}
                places={places}
                snapshot={snapshot}
                draft={draft}
                list={list}
                t={t}
                actions={{
                  save: (task, patch) => window.aecpilot.tasksUpdate(task.id, patch).then(report),
                  dates: save,
                  people: () => setSide('people')
                }}
                onOpen={(id) => setSide({ task: id })}
                onCarry={(event, row) =>
                  begin(event, 'drop', row.task, { start: row.start, due: row.due })
                }
              />
              <div
                className="gantt-pan relative shrink-0"
                onPointerDown={pan}
                onMouseDown={(event) => event.button === 1 && event.preventDefault()}
              >
                <svg
                  ref={chart}
                  width={width}
                  height={height}
                  className="shrink-0 select-none"
                  data-testid="gantt-chart"
                  data-from={range.from}
                  data-day={DAY}
                  onPointerLeave={() => setHover(null)}
                >
                  <defs>
                    <marker
                      id="gantt-arrow"
                      viewBox="0 0 6 6"
                      refX="6"
                      refY="3"
                      markerWidth="6"
                      markerHeight="6"
                      orient="auto"
                    >
                      <path d="M0,0 L6,3 L0,6 z" className="gantt-arrow" />
                    </marker>
                  </defs>
                  {Array.from({ length: range.days }, (_, i) =>
                    isWeekend(addDays(range.from, i)) ? (
                      <rect
                        key={i}
                        x={i * DAY}
                        y={0}
                        width={DAY}
                        height={height}
                        className="gantt-weekend"
                      />
                    ) : null
                  )}
                  {rows.map((row, i) => (
                    <g key={row.task.id}>
                      <line
                        x1={0}
                        x2={width}
                        y1={places.tops[i] + places.heights[i] - 0.5}
                        y2={places.tops[i] + places.heights[i] - 0.5}
                        className="gantt-line"
                      />
                      {row.start || draft ? null : (
                        <rect
                          x={0}
                          y={places.tops[i]}
                          width={width}
                          height={places.heights[i]}
                          fill="transparent"
                          className="cursor-copy"
                          data-testid="gantt-free-row"
                          data-task={row.task.id}
                          onPointerMove={(event) => {
                            if (gesture || !chart.current) return
                            const offset =
                              event.clientX - chart.current.getBoundingClientRect().left
                            const date = addDays(range.from, Math.floor(offset / scale / DAY))
                            if (hover?.id !== row.task.id || hover.date !== date) {
                              setHover({ id: row.task.id, date })
                            }
                          }}
                          onPointerDown={(event) =>
                            begin(event, 'place', row.task, { start: '', due: '' })
                          }
                        />
                      )}
                    </g>
                  ))}
                  <line
                    x1={x(today) + DAY / 2}
                    x2={x(today) + DAY / 2}
                    y1={0}
                    y2={height}
                    className="gantt-today"
                    data-testid="gantt-today"
                  />
                  {links.map(({ from, to }) => {
                    const x1 = x(datesOf(rows[from]).due) + DAY
                    const x2 = x(datesOf(rows[to]).start)
                    return (
                      <path
                        key={`${rows[from].task.id}-${rows[to].task.id}`}
                        d={`M${x1},${middle(from)} H${Math.max(x1 + 6, x2 - 6)} V${middle(to)} H${x2}`}
                        className="gantt-link"
                        markerEnd="url(#gantt-arrow)"
                        data-testid="gantt-link"
                      />
                    )
                  })}
                  {ghost()}
                  {rows.map((row, i) => {
                    const { start, due } = datesOf(row)
                    if (!start) return null
                    const { task } = row
                    const person = people.get(row.draftPerson || task.assignees[0] || '')
                    return (
                      <GanttBar
                        key={task.id}
                        row={row}
                        middle={middle(i)}
                        start={start}
                        due={due}
                        day={DAY}
                        x={x}
                        color={person?.color || statusColor.get(task.status) || '#8a94a0'}
                        overdue={!complete.has(task.status) && due < today}
                        planned={!!draft && row.draftPerson !== undefined}
                        locked={!!draft}
                        moving={gesture?.id === task.id && gesture.kind !== 'link'}
                        shown={shown}
                        t={t}
                        onGrab={(event, kind, grabbed, dates) =>
                          begin(event, kind, grabbed.task, dates)
                        }
                      />
                    )
                  })}
                  {arrowInHand()}
                </svg>
                <OffscreenHints
                  rows={rows.map((row, i) => {
                    const { start, due } = datesOf(row)
                    return start
                      ? {
                          id: row.task.id,
                          title: row.task.title,
                          top: places.tops[i],
                          height: places.heights[i],
                          left: x(start),
                          right: x(due) + DAY,
                          from: shown(start),
                          to: shown(due)
                        }
                      : null
                  })}
                  scroller={scroller}
                  titlesWidth={table.pane}
                  label={(title) => t('gantt.showBar', title)}
                  onReveal={reveal}
                />
              </div>
            </div>
          </div>
        </div>
      )}
    </WorkbenchFrame>
  )
}
