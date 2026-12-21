// The project's task board (tasks T100–T101, UR59): columns are statuses, cards are
// tasks. A card is dragged to another column, opened for its fields, description,
// attachments and comments. Every change goes to the main process, which writes the file
// and tells every window — this one redraws from that, not from its own guess.

import { useState } from 'react'

import { Button } from '../../../donor/components/ui/button'
import { cn } from '../../../donor/lib/utils'
import type { Person, ProjectTask, WorkbenchSnapshot } from '../../../../../shared/workbench'
import { shortDay, type WorkbenchT } from '../i18n'
import { dueState, localToday } from '../use-workbench'

import { WorkbenchFrame } from '../frame'
import { PeoplePanel } from '../PeoplePanel'

import { CardPanel } from './CardPanel'
import { ColumnsPanel } from './ColumnsPanel'
import { initials, layoutBoard } from './board-pure'
import { AgentEdits } from '../AgentEdits'

const DRAG_TYPE = 'application/x-aecpilot-task'

const PRIORITY_COLOR: Record<string, string> = {
  critical: '#c47070',
  high: '#b8a06b',
  medium: '#8a94a0',
  low: '#79b58d'
}

export function BoardView({
  snapshot,
  t,
  locale
}: {
  snapshot: WorkbenchSnapshot
  t: WorkbenchT
  locale: string
}): React.JSX.Element {
  const [openId, setOpenId] = useState<string | null>(null)
  const [columnsOpen, setColumnsOpen] = useState(false)
  const [peopleOpen, setPeopleOpen] = useState(false)
  const [dropTarget, setDropTarget] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const views = layoutBoard(snapshot.board, snapshot.tasks)
  const today = localToday()
  const open = snapshot.tasks.find((task) => task.id === openId) ?? null

  const openCard = (id: string): void => {
    setColumnsOpen(false)
    setPeopleOpen(false)
    setOpenId(id)
  }

  const report = (reply: { ok: boolean; error?: string }): void => {
    setError(reply.ok ? null : (reply.error ?? null))
  }

  const create = async (status?: string): Promise<void> => {
    const reply = await window.aecpilot.tasksCreate({
      title: t('newTask'),
      ...(status ? { status } : {})
    })
    report(reply)
    if (reply.ok) openCard(reply.value.id)
  }

  const moveTo = async (id: string, status: string): Promise<void> => {
    const task = snapshot.tasks.find((candidate) => candidate.id === id)
    if (!task || task.status === status) return
    report(await window.aecpilot.tasksUpdate(id, { status }))
  }

  return (
    <WorkbenchFrame
      testId="board"
      title={t('windowBoard')}
      count={snapshot.tasks.length}
      error={error}
      actions={
        <>
          <AgentEdits t={t} />
          <Button
            size="sm"
            variant="outline"
            onClick={() => {
              setColumnsOpen(false)
              setPeopleOpen((value) => !value)
            }}
          >
            {t('people')}
          </Button>
          <Button
            size="sm"
            variant="outline"
            onClick={() => {
              setPeopleOpen(false)
              setColumnsOpen((value) => !value)
            }}
          >
            {t('columns')}
          </Button>
          <Button size="sm" onClick={() => void create()} data-testid="board-add">
            {t('addTask')}
          </Button>
        </>
      }
      side={
        // One panel at a time: a card opened takes the place of the lists, and back.
        columnsOpen ? (
          <ColumnsPanel board={snapshot.board} t={t} onClose={() => setColumnsOpen(false)} />
        ) : peopleOpen ? (
          <PeoplePanel people={snapshot.people} t={t} onClose={() => setPeopleOpen(false)} />
        ) : open ? (
          <CardPanel
            key={open.id}
            task={open}
            snapshot={snapshot}
            t={t}
            onClose={() => setOpenId(null)}
          />
        ) : null
      }
    >
      <div className="board-columns">
        {views.map(({ column, tasks }) => (
          <section
            key={column.id}
            data-testid={`column-${column.id}`}
            className="board-column"
            data-drop={dropTarget === column.id ? '' : undefined}
            onDragOver={(event) => {
              if (!event.dataTransfer.types.includes(DRAG_TYPE)) return
              event.preventDefault()
              setDropTarget(column.id)
            }}
            onDragLeave={() => setDropTarget((current) => (current === column.id ? null : current))}
            onDrop={(event) => {
              event.preventDefault()
              setDropTarget(null)
              const id = event.dataTransfer.getData(DRAG_TYPE)
              if (id) void moveTo(id, column.id)
            }}
          >
            <div className="board-column-head">
              <span
                className="size-2.5 rounded-full"
                style={{ backgroundColor: column.color }}
                aria-hidden
              />
              <span className="truncate">{column.label}</span>
              <span className="text-muted-foreground font-normal">{tasks.length}</span>
            </div>
            <div className="flex min-h-12 flex-1 flex-col gap-2 overflow-y-auto px-2 pb-2">
              {tasks.map((task) => (
                <Card
                  key={task.id}
                  task={task}
                  people={snapshot.people}
                  today={today}
                  done={column.complete}
                  t={t}
                  open={task.id === openId}
                  locale={locale}
                  onOpen={() => openCard(task.id)}
                />
              ))}
              {tasks.length === 0 ? (
                <p className="text-muted-foreground px-1.5 py-2">{t('empty')}</p>
              ) : null}
            </div>
            <button
              type="button"
              className="text-muted-foreground hover:text-foreground px-3.5 py-2.5 text-left"
              onClick={() => void create(column.id)}
            >
              + {t('addTask')}
            </button>
          </section>
        ))}
      </div>
    </WorkbenchFrame>
  )
}

function Card({
  task,
  people,
  today,
  done,
  open,
  locale,
  t,
  onOpen
}: {
  task: ProjectTask
  people: Person[]
  today: string
  done: boolean
  open: boolean
  locale: string
  t: WorkbenchT
  onOpen: () => void
}): React.JSX.Element {
  const due = dueState(task.due, done || !!task.completed, today)
  const byId = new Map(people.map((person) => [person.id, person]))
  return (
    <button
      type="button"
      draggable
      data-testid="card"
      data-task-id={task.id}
      onDragStart={(event) => {
        event.dataTransfer.setData(DRAG_TYPE, task.id)
        event.dataTransfer.effectAllowed = 'move'
      }}
      onClick={onOpen}
      className="board-card"
      data-open={open ? '' : undefined}
      style={{ borderLeftColor: PRIORITY_COLOR[task.priority] ?? 'transparent' }}
    >
      <span className="text-sm leading-snug font-medium">{task.title}</span>
      <div className="flex flex-wrap items-center gap-1.5 text-xs">
        {task.due ? (
          <span
            data-testid="card-due"
            data-due={due ?? 'ok'}
            className={cn(
              'rounded px-1.5 py-0.5',
              due === 'overdue' && 'bg-destructive/15 text-destructive',
              due === 'soon' && 'bg-amber-500/15 text-amber-700 dark:text-amber-300',
              !due && 'text-muted-foreground'
            )}
            title={due === 'overdue' ? t('overdue') : due === 'soon' ? t('dueSoon') : undefined}
          >
            {shortDay(task.due, locale)}
          </span>
        ) : null}
        {task.attachments.length ? (
          <span className="text-muted-foreground">📎 {task.attachments.length}</span>
        ) : null}
        {task.comments.length ? (
          <span className="text-muted-foreground">💬 {task.comments.length}</span>
        ) : null}
        <span className="ml-auto flex -space-x-1">
          {task.assignees.map((id) => {
            const person = byId.get(id)
            const name = person?.name ?? id
            return (
              <span
                key={id}
                title={name}
                className="border-card flex size-5 items-center justify-center rounded-full border text-[10px] font-medium text-white"
                style={{ backgroundColor: person?.color || '#6b7280' }}
              >
                {initials(name)}
              </span>
            )
          })}
        </span>
      </div>
    </button>
  )
}
