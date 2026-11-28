// One workbench window: the board, the Gantt chart or a canvas (tasks T100–T106).

import { lazy, Suspense, useEffect } from 'react'

import { BoardView } from './board/BoardView'
import { GanttView } from './gantt/GanttView'
import { useWorkbenchLocale, useWorkbenchT } from './i18n'
import { useWorkbench } from './use-workbench'

// Excalidraw is large: only a canvas window loads it.
const CanvasView = lazy(() =>
  import('./canvas/CanvasView').then((module) => ({ default: module.CanvasView }))
)

export function WorkbenchWindow({
  view,
  id,
  focus = ''
}: {
  view: string
  id: string
  focus?: string
}): React.JSX.Element {
  const t = useWorkbenchT()
  const locale = useWorkbenchLocale()
  const { state } = useWorkbench()

  useEffect(() => {
    if (view === 'board') document.title = t('windowBoard')
    if (view === 'gantt') document.title = t('windowGantt')
  }, [t, view])

  if (view === 'canvas') {
    return (
      <Suspense fallback={<Centered>{t('loading')}</Centered>}>
        <CanvasView
          name={id}
          t={t}
          locale={locale}
          snapshot={state.phase === 'ready' ? state.snapshot : null}
          focus={focus}
        />
      </Suspense>
    )
  }
  if (state.phase === 'loading') {
    return <Centered>{t('loading')}</Centered>
  }
  if (state.phase === 'error') {
    return (
      <Centered>
        <span className="text-destructive" data-testid="workbench-error">
          {t('error')}: {state.error}
        </span>
      </Centered>
    )
  }
  if (view === 'board') return <BoardView snapshot={state.snapshot} t={t} />
  if (view === 'gantt') return <GanttView snapshot={state.snapshot} t={t} locale={locale} />
  return <Centered>{view}</Centered>
}

function Centered({ children }: { children: React.ReactNode }): React.JSX.Element {
  return (
    <div className="bg-background text-muted-foreground flex h-screen items-center justify-center text-sm">
      {children}
    </div>
  )
}
