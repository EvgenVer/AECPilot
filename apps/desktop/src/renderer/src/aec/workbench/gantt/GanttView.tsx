// The project's Gantt chart (task T102, UR59): bars by the cards' dates, milestones,
// dependency arrows, today and overdue marks. A bar dragged sideways moves the task and
// the main process moves the tasks waiting on it. A plan draft — counted by the program
// for the agent or for «Разложить» — lies over the chart until «Применить» or
// «Отклонить».

import { useMemo, useState } from 'react'

import { Button } from '../../../donor/components/ui/button'
import { cn } from '../../../donor/lib/utils'
import type { Person, WorkbenchSnapshot } from '../../../../../shared/workbench'
import { PeoplePanel } from '../PeoplePanel'
import type { WorkbenchT } from '../i18n'
import { localToday } from '../use-workbench'

import {
  addDays,
  daysBetween,
  dependencyLinks,
  ganttRange,
  ganttRows,
  isWeekend,
  monthSpans,
  type GanttRow
} from './gantt-pure'
import { AgentEdits } from '../AgentEdits'

const DAY = 28
const ROW = 34
const HEAD = 44
const LABEL = 260
const BAR = 20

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
  const [planOpen, setPlanOpen] = useState(false)
  const [peopleOpen, setPeopleOpen] = useState(false)
  const [drag, setDrag] = useState<{ id: string; x0: number; shift: number } | null>(null)

  const draft = snapshot.plan
  const today = localToday()
  const rows = useMemo(() => ganttRows(snapshot.tasks, draft), [snapshot.tasks, draft])
  const range = useMemo(() => ganttRange(rows, today), [rows, today])
  const links = useMemo(() => dependencyLinks(rows), [rows])
  const months = useMemo(() => monthSpans(range.from, range.days, locale), [range, locale])
  const people = new Map(snapshot.people.map((person) => [person.id, person]))
  const complete = new Set(snapshot.board.columns.filter((c) => c.complete).map((c) => c.id))
  const statusColor = new Map(snapshot.board.columns.map((c) => [c.id, c.color]))
  const width = range.days * DAY
  const height = HEAD + Math.max(rows.length, 1) * ROW
  const x = (date: string): number => daysBetween(range.from, date) * DAY

  const report = (reply: { ok: boolean; error?: string }): boolean => {
    setError(reply.ok ? null : (reply.error ?? null))
    return reply.ok
  }

  const finishDrag = async (): Promise<void> => {
    const current = drag
    setDrag(null)
    if (!current || current.shift === 0) return
    const task = snapshot.tasks.find((one) => one.id === current.id)
    if (!task) return
    const move = (date: string): string => (date ? addDays(date, current.shift) : date)
    const reply = await window.aecpilot.tasksMove(task.id, move(task.start), move(task.due))
    if (report(reply) && reply.ok && reply.value.moved.length) {
      setNotice(t('gantt.movedDependents', reply.value.moved.length))
    }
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
    if (draft) report(await window.aecpilot.tasksPlanDiscard(draft.id))
  }

  return (
    <div className="bg-background text-foreground flex h-screen flex-col" data-testid="gantt">
      <header className="border-border flex items-center gap-2 border-b px-4 py-2">
        <h1 className="text-sm font-semibold">{t('windowGantt')}</h1>
        <div className="ml-auto flex items-center gap-2">
          <AgentEdits t={t} />
          <Button size="sm" variant="outline" onClick={() => setPeopleOpen((open) => !open)}>
            {t('people')}
          </Button>
          <Button
            size="sm"
            variant="outline"
            data-testid="gantt-plan-open"
            disabled={snapshot.people.length === 0}
            title={snapshot.people.length === 0 ? t('gantt.noPeople') : undefined}
            onClick={() => setPlanOpen((open) => !open)}
          >
            {t('gantt.plan')}
          </Button>
        </div>
      </header>
      {draft ? (
        <DraftBar
          draft={draft}
          titleOf={(id) => snapshot.tasks.find((one) => one.id === id)?.title ?? id}
          t={t}
          onApply={() => void apply()}
          onDiscard={() => void discard()}
        />
      ) : null}
      {error ? (
        <div className="text-destructive border-border border-b px-4 py-1 text-xs" role="alert">
          {error}
        </div>
      ) : notice ? (
        <div
          className="text-muted-foreground border-border border-b px-4 py-1 text-xs"
          data-testid="gantt-notice"
        >
          {notice}
        </div>
      ) : null}
      <div className="flex min-h-0 flex-1">
        <main className="min-w-0 flex-1 overflow-auto">
          {rows.length === 0 ? (
            <p className="text-muted-foreground p-6 text-sm">{t('gantt.empty')}</p>
          ) : (
            <div className="flex" style={{ width: LABEL + width }}>
              <div
                className="bg-background border-border sticky left-0 z-10 shrink-0 border-r"
                style={{ width: LABEL }}
              >
                <div style={{ height: HEAD }} className="border-border border-b" />
                {rows.map((row) => (
                  <div
                    key={row.task.id}
                    className="border-border/50 flex items-center gap-2 border-b px-3 text-xs"
                    style={{ height: ROW }}
                    data-testid="gantt-row"
                  >
                    <span className="min-w-0 flex-1 truncate" title={row.task.title}>
                      {row.task.title}
                    </span>
                    <span className="text-muted-foreground shrink-0">{whoLabel(row, people)}</span>
                  </div>
                ))}
              </div>
              <svg
                width={width}
                height={height}
                className="shrink-0 select-none"
                onPointerMove={(event) => {
                  if (!drag) return
                  setDrag({ ...drag, shift: Math.round((event.clientX - drag.x0) / DAY) })
                }}
                onPointerUp={() => void finishDrag()}
                onPointerLeave={() => void finishDrag()}
              >
                {Array.from({ length: range.days }, (_, i) => {
                  const date = addDays(range.from, i)
                  return (
                    <g key={date}>
                      {isWeekend(date) ? (
                        <rect
                          x={i * DAY}
                          y={HEAD}
                          width={DAY}
                          height={height - HEAD}
                          className="fill-muted/50"
                        />
                      ) : null}
                      <text
                        x={i * DAY + DAY / 2}
                        y={HEAD - 8}
                        textAnchor="middle"
                        className="fill-muted-foreground text-[10px]"
                      >
                        {Number(date.slice(8))}
                      </text>
                    </g>
                  )
                })}
                {months.map((month) => (
                  <text
                    key={month.start}
                    x={month.start * DAY + 4}
                    y={16}
                    className="fill-foreground text-[11px] font-medium"
                  >
                    {month.label}
                  </text>
                ))}
                <line x1={0} x2={width} y1={HEAD} y2={HEAD} className="stroke-border" />
                <line
                  x1={x(today) + DAY / 2}
                  x2={x(today) + DAY / 2}
                  y1={HEAD}
                  y2={height}
                  className="stroke-primary"
                  strokeDasharray="3 3"
                  data-testid="gantt-today"
                />
                {links.map((link) => {
                  const from = rows[link.from]
                  const to = rows[link.to]
                  const x1 = x(from.due) + DAY
                  const y1 = HEAD + link.from * ROW + ROW / 2
                  const x2 = x(to.start)
                  const y2 = HEAD + link.to * ROW + ROW / 2
                  const bend = Math.max(x1 + 6, x2 - 6)
                  return (
                    <path
                      key={`${link.from}-${link.to}`}
                      d={`M${x1},${y1} H${bend} V${y2} H${x2}`}
                      className="stroke-muted-foreground fill-none"
                      markerEnd="url(#gantt-arrow)"
                      data-testid="gantt-link"
                    />
                  )
                })}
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
                    <path d="M0,0 L6,3 L0,6 z" className="fill-muted-foreground" />
                  </marker>
                </defs>
                {rows.map((row, i) => {
                  if (!row.start) return null
                  const shift = drag?.id === row.task.id ? drag.shift * DAY : 0
                  const y = HEAD + i * ROW + (ROW - BAR) / 2
                  const done = complete.has(row.task.status)
                  const overdue = !done && !!row.task.due && row.task.due < today
                  const person =
                    row.draftPerson !== undefined
                      ? row.draftPerson && people.get(row.draftPerson)
                      : people.get(row.task.assignees[0] ?? '')
                  const color = person
                    ? person.color
                    : (statusColor.get(row.task.status) ?? '#8a94a0')
                  if (row.milestone) {
                    const cx = x(row.due) + DAY / 2 + shift
                    const cy = y + BAR / 2
                    return (
                      <path
                        key={row.task.id}
                        d={`M${cx},${cy - 8} L${cx + 8},${cy} L${cx},${cy + 8} L${cx - 8},${cy} z`}
                        fill={color}
                        className={cn(overdue && 'stroke-destructive')}
                        strokeWidth={overdue ? 2 : 0}
                        data-testid="gantt-milestone"
                      />
                    )
                  }
                  const left = x(row.start) + shift
                  const span = (daysBetween(row.start, row.due) + 1) * DAY
                  return (
                    <g key={row.task.id}>
                      {row.was?.start ? (
                        <rect
                          x={x(row.was.start)}
                          y={y + BAR / 2 - 2}
                          width={
                            (daysBetween(row.was.start, row.was.due || row.was.start) + 1) * DAY
                          }
                          height={4}
                          rx={2}
                          className="fill-muted-foreground/40"
                        />
                      ) : null}
                      <rect
                        x={left + 1}
                        y={y}
                        width={Math.max(span - 2, 6)}
                        height={BAR}
                        rx={6}
                        fill={color}
                        fillOpacity={draft && row.draftPerson !== undefined ? 0.55 : 0.85}
                        stroke={overdue ? 'var(--destructive, #c47070)' : 'none'}
                        strokeWidth={overdue ? 2 : 0}
                        strokeDasharray={row.draftPerson !== undefined ? '4 3' : undefined}
                        className={cn(!draft && 'cursor-grab')}
                        data-testid="gantt-bar"
                        data-task={row.task.id}
                        data-start={row.start}
                        data-due={row.due}
                        data-overdue={overdue ? '1' : undefined}
                        onPointerDown={(event) => {
                          if (draft) return
                          ;(event.target as Element).setPointerCapture?.(event.pointerId)
                          setDrag({ id: row.task.id, x0: event.clientX, shift: 0 })
                        }}
                      >
                        <title>{`${row.task.title}: ${row.start} — ${row.due}`}</title>
                      </rect>
                      {row.task.progress > 0 ? (
                        <rect
                          x={left + 1}
                          y={y + BAR - 3}
                          width={Math.max(((span - 2) * row.task.progress) / 100, 0)}
                          height={3}
                          rx={1.5}
                          className="fill-foreground/50 pointer-events-none"
                        />
                      ) : null}
                    </g>
                  )
                })}
              </svg>
            </div>
          )}
        </main>
        {planOpen && !draft ? (
          <PlanPanel
            people={snapshot.people}
            today={today}
            t={t}
            onClose={() => setPlanOpen(false)}
            onDone={(message) => {
              setPlanOpen(false)
              setNotice(message)
            }}
            onError={setError}
          />
        ) : null}
        {peopleOpen ? (
          <PeoplePanel people={snapshot.people} t={t} onClose={() => setPeopleOpen(false)} />
        ) : null}
      </div>
    </div>
  )
}

function whoLabel(row: GanttRow, people: Map<string, Person>): string {
  const ids =
    row.draftPerson !== undefined ? (row.draftPerson ? [row.draftPerson] : []) : row.task.assignees
  return ids.map((id) => (id === 'agent' ? 'AECPilot' : (people.get(id)?.name ?? id))).join(', ')
}

function DraftBar({
  draft,
  titleOf,
  t,
  onApply,
  onDiscard
}: {
  draft: NonNullable<WorkbenchSnapshot['plan']>
  titleOf: (id: string) => string
  t: WorkbenchT
  onApply: () => void
  onDiscard: () => void
}): React.JSX.Element {
  return (
    <div
      className="border-border bg-primary/5 flex flex-wrap items-center gap-3 border-b px-4 py-2 text-xs"
      data-testid="gantt-draft"
    >
      <span className="font-medium">
        {t(draft.by === 'agent' ? 'gantt.draftAgent' : 'gantt.draftPerson')}
      </span>
      <span className="text-muted-foreground">
        {t('gantt.draftSummary', draft.items.length, draft.finish || '—')}
      </span>
      {draft.unplaced.length ? (
        <span className="text-destructive" data-testid="gantt-unplaced">
          {t('gantt.unplaced')}:{' '}
          {draft.unplaced
            .map((one) => `${titleOf(one.taskId)} (${t(`gantt.reason.${one.reason}`)})`)
            .join(', ')}
        </span>
      ) : null}
      <div className="ml-auto flex gap-2">
        <Button size="sm" variant="outline" onClick={onDiscard} data-testid="gantt-discard">
          {t('gantt.discard')}
        </Button>
        <Button size="sm" onClick={onApply} data-testid="gantt-apply">
          {t('gantt.apply')}
        </Button>
      </div>
    </div>
  )
}

function PlanPanel({
  people,
  today,
  t,
  onClose,
  onDone,
  onError
}: {
  people: Person[]
  today: string
  t: WorkbenchT
  onClose: () => void
  onDone: (message: string) => void
  onError: (message: string | null) => void
}): React.JSX.Element {
  const [chosen, setChosen] = useState<string[]>(people.map((person) => person.id))
  const [start, setStart] = useState(today)
  const [busy, setBusy] = useState(false)

  const run = async (): Promise<void> => {
    setBusy(true)
    const reply = await window.aecpilot.tasksPlan({ peopleIds: chosen, start })
    setBusy(false)
    if (reply.ok) onDone(t('gantt.counted', reply.value.items.length))
    else onError(reply.error)
  }

  return (
    <aside
      className="border-border bg-background flex w-72 shrink-0 flex-col gap-3 overflow-y-auto border-l p-3 text-xs"
      data-testid="gantt-plan-panel"
    >
      <div className="flex items-center">
        <h2 className="text-sm font-semibold">{t('gantt.plan')}</h2>
        <Button size="sm" variant="ghost" className="ml-auto" onClick={onClose}>
          ✕
        </Button>
      </div>
      <p className="text-muted-foreground">{t('gantt.planHint')}</p>
      <div className="flex flex-col gap-1">
        {people.map((person) => (
          <label key={person.id} className="flex items-center gap-1.5">
            <input
              type="checkbox"
              checked={chosen.includes(person.id)}
              onChange={() =>
                setChosen((current) =>
                  current.includes(person.id)
                    ? current.filter((id) => id !== person.id)
                    : [...current, person.id]
                )
              }
            />
            <span
              className="size-2.5 rounded-full"
              style={{ backgroundColor: person.color }}
              aria-hidden
            />
            {person.name}
            <span className="text-muted-foreground">{person.roles.join(', ')}</span>
          </label>
        ))}
      </div>
      <label className="flex flex-col gap-1">
        <span className="text-muted-foreground">{t('gantt.startFrom')}</span>
        <input
          type="date"
          className="border-input bg-background h-8 rounded-md border px-2 text-sm"
          value={start}
          onChange={(event) => setStart(event.target.value)}
        />
      </label>
      <Button
        size="sm"
        disabled={busy || chosen.length === 0 || !start}
        onClick={() => void run()}
        data-testid="gantt-plan-run"
      >
        {t('gantt.planRun')}
      </Button>
    </aside>
  )
}
