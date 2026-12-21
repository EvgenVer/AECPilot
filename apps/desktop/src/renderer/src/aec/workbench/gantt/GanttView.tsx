// The project's Gantt chart (tasks T102 and T140, UR59): the plan is built here by hand and
// by «Разложить».
//
// Every task has a row. A task without dates is put on the chart by a click on the day it
// starts, by drawing its bar across its row, or by dragging its name onto the timeline; a
// bar is moved by its middle and stretched by its edges; an arrow drawn from a bar's end to
// another row makes that task wait. None of it needs an assignee — one is chosen in the same
// row. The main process writes the dates and moves the tasks waiting on the changed one.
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

import { AssigneeMenu } from './AssigneeMenu'
import { DraftBar } from './DraftBar'
import { BAR, barY, GanttBar, middle, ROW } from './GanttBar'
import {
  addDays,
  daysBetween,
  defaultSpan,
  dependencyLinks,
  dragDates,
  ganttRange,
  ganttRows,
  isWeekend,
  keepOrder,
  monthSpans,
  SCALES,
  type DragKind,
  type GanttRow,
  type GanttScale
} from './gantt-pure'
import { OffscreenHints } from './OffscreenHints'
import { PlanPanel } from './PlanPanel'
import { useTitleColumn } from './title-column'

const HEAD = 48
/** The pointer this close to the chart's side scrolls it under a drag. */
const SCROLL_EDGE = 36
const SCALE_KEY = 'aecpilot.gantt.scale'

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
  const [scale, setScale] = useState<GanttScale>(() => {
    const kept = window.localStorage.getItem(SCALE_KEY)
    return kept && kept in SCALES ? (kept as GanttScale) : 'day'
  })
  const [gesture, setGesture] = useState<Gesture | null>(null)
  const [hover, setHover] = useState<{ id: string; date: string } | null>(null)
  /** Dates just dropped, drawn until the snapshot that holds them arrives. */
  const [dropped, setDropped] = useState<(Dates & { id: string; seen: unknown }) | null>(null)
  const scroller = useRef<HTMLDivElement>(null)
  const chart = useRef<SVGSVGElement>(null)
  const titles = useTitleColumn(scroller)

  const DAY = SCALES[scale]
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
  const months = useMemo(() => monthSpans(range.from, range.days, locale), [range, locale])
  const people = new Map(snapshot.people.map((person) => [person.id, person]))
  const complete = new Set(snapshot.board.columns.filter((c) => c.complete).map((c) => c.id))
  const statusColor = new Map(snapshot.board.columns.map((c) => [c.id, c.color]))
  const unplaced = new Map((draft?.unplaced ?? []).map((one) => [one.taskId, one.reason]))
  const undated = rows.filter((row) => !row.start)
  const width = range.days * DAY
  const height = Math.max(rows.length, 1) * ROW
  const empty = rows.length === 0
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
  useLayoutEffect(() => {
    const box = scroller.current
    if (!box) {
      view.current = null
      return
    }
    const before = view.current
    view.current = { from: range.from, day: DAY }
    box.scrollLeft = before
      ? (box.scrollLeft / before.day + daysBetween(range.from, before.from)) * DAY
      : (daysBetween(range.from, today) - 2) * DAY
  }, [range.from, DAY, today, empty])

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
  const live = useRef({ range, rows, snapshot })
  useLayoutEffect(() => {
    live.current = { range, rows, snapshot }
  }, [range, rows, snapshot])

  const report = (reply: { ok: boolean; error?: string }): boolean => {
    setError(reply.ok ? null : (reply.error ?? null))
    if (!reply.ok) setNotice(null)
    return reply.ok
  }

  const save = async (task: ProjectTask, dates: Dates): Promise<void> => {
    if (dates.start === task.start && dates.due === task.due) return
    setDropped({ ...dates, id: task.id, seen: live.current.snapshot.tasks })
    const reply = await window.aecpilot.tasksMove(task.id, dates.start, dates.due)
    if (!report(reply) || !reply.ok) {
      setDropped(null)
      return
    }
    const saved = t('gantt.saved', task.title, shown(dates.start || dates.due), shown(dates.due))
    setNotice(
      reply.value.moved.length
        ? `${saved}. ${t('gantt.movedDependents', reply.value.moved.length)}`
        : saved
    )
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
    if (report(moved)) setNotice(t('gantt.linked', target.title, source.title))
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
    const origin = { x: event.clientX, y: event.clientY }
    let pointer = origin
    let moved = false
    let current: Gesture | null = null
    const dateAt = (clientX: number): string =>
      addDays(
        live.current.range.from,
        Math.floor((clientX - svg.getBoundingClientRect().left) / DAY)
      )
    /** Over the timeline itself: not the names, not a panel, not outside the window. */
    const onTimeline = (): boolean => {
      const edges = box.getBoundingClientRect()
      return (
        pointer.x > edges.left + titles.width &&
        pointer.x < edges.right &&
        pointer.y > edges.top &&
        pointer.y < edges.bottom
      )
    }
    const grabbed = dateAt(origin.x)
    const span = defaultSpan(task)

    const update = (): void => {
      const plane = svg.getBoundingClientRect()
      if (kind === 'link') {
        const y = pointer.y - plane.top
        const over = onTimeline() ? (live.current.rows[Math.floor(y / ROW)]?.task.id ?? null) : null
        current = { kind, id: task.id, x: pointer.x - plane.left, y, over }
      } else {
        // A name carried from the list lands only once it is over the timeline.
        const landed = kind !== 'drop' || onTimeline()
        current = {
          kind,
          id: task.id,
          dates: landed ? dragDates(kind, dates, grabbed, dateAt(pointer.x), span) : null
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
    const timer = setInterval(() => {
      if (!moved) return
      const edges = box.getBoundingClientRect()
      const left = edges.left + titles.width
      let by = 0
      if (pointer.x > edges.right - SCROLL_EDGE) by = 28
      else if (pointer.x < left + SCROLL_EDGE && (kind !== 'drop' || pointer.x > left)) by = -28
      if (!by) return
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
      return { start: dropped.start || dropped.due, due: dropped.due }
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
        y={barY(i)}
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
          <rect x={0} y={over * ROW} width={width} height={ROW} className="gantt-link-target" />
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
      actions={
        <>
          <div className="workbench-segments" role="group" aria-label={t('gantt.scaleLabel')}>
            {(Object.keys(SCALES) as GanttScale[]).map((one) => (
              <button
                key={one}
                type="button"
                aria-pressed={scale === one}
                data-testid={`gantt-scale-${one}`}
                onClick={() => {
                  setScale(one)
                  window.localStorage.setItem(SCALE_KEY, one)
                }}
              >
                {t(`gantt.scale.${one}`)}
              </button>
            ))}
          </div>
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
          <div style={{ width: titles.width + width }}>
            <div className="gantt-head" style={{ height: HEAD }}>
              <div className="gantt-titles gantt-titles-head" style={{ width: titles.width }}>
                <span className="min-w-0 flex-1 truncate">{t('gantt.task')}</span>
                <button
                  type="button"
                  className="workbench-link"
                  title={t('gantt.sortHint')}
                  data-testid="gantt-sort"
                  onClick={() => setOrder({ draftId, ids: sorted.map((row) => row.task.id) })}
                >
                  {t('gantt.sort')}
                </button>
              </div>
              <div className="relative shrink-0" style={{ width, height: HEAD }} aria-hidden>
                {months.map((month) => (
                  <div
                    key={month.start}
                    className="gantt-month"
                    style={{ left: month.start * DAY, width: month.length * DAY }}
                  >
                    <span style={{ left: titles.width + 6 }}>{month.label}</span>
                  </div>
                ))}
                <svg width={width} height={HEAD}>
                  {Array.from({ length: range.days }, (_, i) => {
                    const date = addDays(range.from, i)
                    const monday = new Date(`${date}T00:00:00Z`).getUTCDay() === 1
                    if (scale === 'month' || (scale === 'week' && !monday)) return null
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
              <div className="gantt-titles" style={{ width: titles.width }}>
                {rows.map((row) => (
                  <div
                    key={row.task.id}
                    className="gantt-title-row"
                    style={{ height: ROW }}
                    data-testid="gantt-row"
                    data-task={row.task.id}
                  >
                    <span
                      className="size-2 shrink-0 rounded-full"
                      style={{ backgroundColor: statusColor.get(row.task.status) ?? '#8a94a0' }}
                      aria-hidden
                    />
                    <button
                      type="button"
                      className={cn('gantt-title', !draft && 'cursor-grab')}
                      title={row.task.title}
                      data-testid="gantt-title"
                      onClick={() => setSide({ task: row.task.id })}
                      onPointerDown={(event) =>
                        begin(event, 'drop', row.task, { start: row.start, due: row.due })
                      }
                    >
                      {row.task.title}
                    </button>
                    {unplaced.has(row.task.id) ? (
                      <span className="gantt-flag gantt-flag-warn" data-testid="gantt-row-reason">
                        {t(`gantt.reason.${unplaced.get(row.task.id)}`)}
                      </span>
                    ) : !row.start ? (
                      <span className="gantt-flag" data-testid="gantt-no-dates">
                        {t('gantt.noDates')}
                      </span>
                    ) : !row.task.due && !draft ? (
                      <span className="gantt-flag" data-testid="gantt-no-due">
                        {t('gantt.noDue')}
                      </span>
                    ) : null}
                    <AssigneeMenu
                      task={row.task}
                      draftPerson={row.draftPerson}
                      people={snapshot.people}
                      disabled={!!draft}
                      t={t}
                      onChange={(assignees) =>
                        void window.aecpilot.tasksUpdate(row.task.id, { assignees }).then(report)
                      }
                      onAddPeople={() => setSide('people')}
                    />
                  </div>
                ))}
                <div
                  role="separator"
                  aria-orientation="vertical"
                  aria-label={t('gantt.resize')}
                  aria-valuenow={titles.width}
                  title={t('gantt.resize')}
                  tabIndex={0}
                  className="gantt-resize"
                  data-testid="gantt-resize"
                  onPointerDown={titles.drag}
                  onDoubleClick={titles.fit}
                  onKeyDown={titles.keys}
                />
              </div>
              <div className="relative shrink-0">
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
                        y1={(i + 1) * ROW - 0.5}
                        y2={(i + 1) * ROW - 0.5}
                        className="gantt-line"
                      />
                      {row.start || draft ? null : (
                        <rect
                          x={0}
                          y={i * ROW}
                          width={width}
                          height={ROW}
                          fill="transparent"
                          className="cursor-copy"
                          data-testid="gantt-free-row"
                          data-task={row.task.id}
                          onPointerMove={(event) => {
                            if (gesture || !chart.current) return
                            const offset =
                              event.clientX - chart.current.getBoundingClientRect().left
                            const date = addDays(range.from, Math.floor(offset / DAY))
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
                        index={i}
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
                  rows={rows.map((row) => {
                    const { start, due } = datesOf(row)
                    return start
                      ? {
                          id: row.task.id,
                          title: row.task.title,
                          left: x(start),
                          right: x(due) + DAY,
                          from: shown(start),
                          to: shown(due)
                        }
                      : null
                  })}
                  rowHeight={ROW}
                  scroller={scroller}
                  titlesWidth={titles.width}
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
