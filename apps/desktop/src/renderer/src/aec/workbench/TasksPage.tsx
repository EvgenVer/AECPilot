// «Задачи проекта» in the main window (tasks T100–T102, UR63): where the board, the
// Gantt chart and canvases open in their own windows, and a short list of what is due.
// In the «server + laptop» mode the buttons stay visible but are off, with the reason.

import { useEffect, useState } from 'react'

import { Button } from '../../donor/components/ui/button'
import { useAecT } from '../../shared/i18n'

import { useWorkbench } from './use-workbench'

export default function TasksPage(): React.JSX.Element {
  const t = useAecT()
  const [availability, setAvailability] = useState<{ available: boolean; reason: string } | null>(
    null
  )
  const [error, setError] = useState<string | null>(null)
  const { state } = useWorkbench()

  useEffect(() => {
    void window.aecpilot.workbenchAvailable().then(setAvailability)
  }, [])

  const open = async (view: 'board' | 'gantt'): Promise<void> => {
    const reply = await window.aecpilot.workbenchOpenWindow({ view })
    setError(reply.ok ? null : reply.error)
  }

  const off = availability !== null && !availability.available
  const tasks = state.phase === 'ready' ? state.snapshot.tasks : []
  const open_ = tasks.filter((task) => !task.completed)
  const upcoming = [...open_]
    .filter((task) => task.due)
    .sort((a, b) => a.due.localeCompare(b.due))
    .slice(0, 8)

  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-4 p-6" data-testid="tasks-page">
      <h1 className="text-lg font-semibold">{t('workbench.title')}</h1>
      <p className="text-muted-foreground text-sm">{t('workbench.intro')}</p>
      <div className="flex flex-wrap gap-2">
        <Button disabled={off} onClick={() => void open('board')} data-testid="open-board">
          {t('workbench.openBoard')}
        </Button>
        <Button
          disabled={off}
          variant="outline"
          onClick={() => void open('gantt')}
          data-testid="open-gantt"
        >
          {t('workbench.openGantt')}
        </Button>
      </div>
      {off ? (
        <p className="text-muted-foreground text-sm" data-testid="tasks-off">
          {availability?.reason}
        </p>
      ) : null}
      {error ? (
        <p className="text-destructive text-sm" role="alert">
          {error}
        </p>
      ) : null}
      {state.phase === 'ready' ? (
        <section className="flex flex-col gap-2">
          <p className="text-muted-foreground text-xs" data-testid="tasks-page-count">
            {open_.length} / {tasks.length}
          </p>
          <ul className="flex flex-col gap-1 text-sm" data-testid="tasks-page-list">
            {upcoming.map((task) => (
              <li key={task.id} className="flex gap-3">
                <span className="text-muted-foreground w-24 shrink-0 tabular-nums">{task.due}</span>
                <span className="truncate">{task.title}</span>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </div>
  )
}
