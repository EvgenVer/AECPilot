// «Задачи проекта» in the main window (tasks T100–T102, UR63): where the board, the
// Gantt chart and canvases open in their own windows, and a short list of what is due.
// In the «server + laptop» mode the buttons stay visible but are off, with the reason.

import { useEffect, useState } from 'react'

import { Button } from '../../donor/components/ui/button'
import { useAecT, useI18n } from '../../shared/i18n'
import { AecPage } from '../shell/AecPage'

import { shortDay } from './i18n'
import { useWorkbench } from './use-workbench'
import './workbench.css'

export default function TasksPage(): React.JSX.Element {
  const t = useAecT()
  const { locale } = useI18n()
  const [availability, setAvailability] = useState<{ available: boolean; reason: string } | null>(
    null
  )
  const [error, setError] = useState<string | null>(null)
  const { state } = useWorkbench()
  const [canvases, setCanvases] = useState<{ name: string; updatedAt: string }[]>([])
  const [canvasName, setCanvasName] = useState('')

  useEffect(() => {
    const refresh = (): void =>
      void window.aecpilot.canvasList().then((reply) => {
        if (reply.ok) setCanvases(reply.value)
      })
    refresh()
    return window.aecpilot.onCanvasChanged((change) => {
      if (change.name === null) refresh()
    })
  }, [])

  const openCanvas = async (name: string): Promise<void> => {
    const reply = await window.aecpilot.workbenchOpenWindow({ view: 'canvas', id: name })
    setError(reply.ok ? null : reply.error)
  }

  const createCanvas = async (): Promise<void> => {
    const name = canvasName.trim()
    if (!name) return
    const reply = await window.aecpilot.canvasCreate(name)
    if (!reply.ok) {
      setError(reply.error)
      return
    }
    setCanvasName('')
    setCanvases((current) => [...current.filter((one) => one.name !== name), reply.value])
    await openCanvas(name)
  }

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
    <AecPage description={t('workbench.intro')} testId="tasks-page" title={t('workbench.title')}>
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
      <section className="flex flex-col gap-2" data-testid="canvases">
        <h2 className="text-sm font-semibold">{t('workbench.canvases')}</h2>
        {canvases.length === 0 ? (
          <p className="text-muted-foreground text-xs">{t('workbench.noCanvases')}</p>
        ) : (
          <ul className="flex flex-col gap-1 text-sm" data-testid="canvas-list">
            {canvases.map((canvas) => (
              <li key={canvas.name}>
                <button
                  type="button"
                  disabled={off}
                  className="underline-offset-2 hover:underline disabled:opacity-50"
                  onClick={() => void openCanvas(canvas.name)}
                >
                  {canvas.name}
                </button>
              </li>
            ))}
          </ul>
        )}
        <form
          className="workbench-form flex max-w-md gap-2"
          onSubmit={(event) => {
            event.preventDefault()
            void createCanvas()
          }}
        >
          <input
            placeholder={t('workbench.canvasName')}
            value={canvasName}
            disabled={off}
            data-testid="canvas-new-name"
            onChange={(event) => setCanvasName(event.target.value)}
          />
          <Button size="sm" type="submit" disabled={off || !canvasName.trim()}>
            {t('workbench.newCanvas')}
          </Button>
        </form>
      </section>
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
          <h2 className="text-sm font-semibold">{t('workbench.upcoming')}</h2>
          <p className="text-muted-foreground text-xs" data-testid="tasks-page-count">
            {tasks.length === 0
              ? t('workbench.empty')
              : t('workbench.openCount', open_.length, tasks.length)}
          </p>
          <ul className="flex flex-col gap-1 text-sm" data-testid="tasks-page-list">
            {upcoming.map((task) => (
              <li key={task.id} className="flex gap-3">
                <span className="text-muted-foreground w-28 shrink-0 tabular-nums">
                  {shortDay(task.due, locale)}
                </span>
                <span className="truncate">{task.title}</span>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </AecPage>
  )
}
