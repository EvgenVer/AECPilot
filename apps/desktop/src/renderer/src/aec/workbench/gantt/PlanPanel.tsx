// «Разложить» (tasks T102 and T141, UR59): which tasks, on whom, from what day. People are
// optional — with nobody chosen the program counts dates only, so many tasks at a time.

import { useState } from 'react'

import { Button } from '../../../donor/components/ui/button'
import { MAX_PARALLEL, type Person } from '../../../../../shared/workbench'
import { SidePanel } from '../frame'
import type { WorkbenchT } from '../i18n'

export function PlanPanel({
  people,
  undated,
  today,
  t,
  onClose,
  onDone,
  onError
}: {
  people: Person[]
  /** The open tasks without a due date. */
  undated: string[]
  today: string
  t: WorkbenchT
  onClose: () => void
  onDone: (message: string) => void
  onError: (message: string | null) => void
}): React.JSX.Element {
  const [chosen, setChosen] = useState<string[]>(people.map((person) => person.id))
  const [start, setStart] = useState(today)
  const [parallel, setParallel] = useState(1)
  const [onlyUndated, setOnlyUndated] = useState(false)
  const [busy, setBusy] = useState(false)
  const onto = chosen.filter((id) => people.some((person) => person.id === id))

  const run = async (): Promise<void> => {
    setBusy(true)
    const reply = await window.aecpilot.tasksPlan({
      peopleIds: onto,
      start,
      parallel,
      ...(onlyUndated ? { taskIds: undated } : {})
    })
    setBusy(false)
    if (reply.ok) onDone(t('gantt.counted', reply.value.items.length))
    else onError(reply.error)
  }

  return (
    <SidePanel
      testId="gantt-plan-panel"
      title={t('gantt.plan')}
      closeLabel={t('close')}
      onClose={onClose}
    >
      <div className="workbench-panel-body">
        <p className="text-muted-foreground">{t('gantt.planHint')}</p>
        <fieldset className="workbench-field">
          <legend>{t('gantt.which')}</legend>
          <label className="workbench-check">
            <input type="radio" checked={!onlyUndated} onChange={() => setOnlyUndated(false)} />
            {t('gantt.whichAll')}
          </label>
          <label className="workbench-check">
            <input
              type="radio"
              checked={onlyUndated}
              data-testid="gantt-plan-undated"
              onChange={() => setOnlyUndated(true)}
            />
            {t('gantt.whichUndated', undated.length)}
          </label>
        </fieldset>
        {people.length ? (
          <fieldset className="workbench-field">
            <legend>{t('people')}</legend>
            {people.map((person) => (
              <label key={person.id} className="workbench-check">
                <input
                  type="checkbox"
                  checked={chosen.includes(person.id)}
                  onChange={(event) =>
                    setChosen((current) =>
                      event.target.checked
                        ? [...current, person.id]
                        : current.filter((id) => id !== person.id)
                    )
                  }
                />
                <span
                  className="size-2.5 shrink-0 rounded-full"
                  style={{ backgroundColor: person.color }}
                  aria-hidden
                />
                {person.name}
                <span className="text-muted-foreground truncate">{person.roles.join(', ')}</span>
              </label>
            ))}
          </fieldset>
        ) : null}
        {onto.length === 0 ? (
          <div className="workbench-field" data-testid="gantt-plan-nameless">
            <p>{t('gantt.namelessHint')}</p>
            {onlyUndated ? <p>{t('gantt.namelessOthers')}</p> : null}
            <label className="workbench-field">
              <span>{t('gantt.parallel')}</span>
              <input
                type="number"
                min={1}
                max={MAX_PARALLEL}
                value={parallel}
                data-testid="gantt-plan-parallel"
                onChange={(event) =>
                  setParallel(Math.min(MAX_PARALLEL, Math.max(1, Number(event.target.value) || 1)))
                }
              />
            </label>
          </div>
        ) : null}
        <label className="workbench-field">
          <span>{t('gantt.startFrom')}</span>
          <input type="date" value={start} onChange={(event) => setStart(event.target.value)} />
        </label>
        <Button
          disabled={busy || !start || (onlyUndated && undated.length === 0)}
          onClick={() => void run()}
          data-testid="gantt-plan-run"
        >
          {t('gantt.planRun')}
        </Button>
      </div>
    </SidePanel>
  )
}
