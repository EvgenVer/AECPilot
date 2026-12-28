// Who does a task, chosen in its row of the Gantt chart (task T140, UR59). Nobody is a
// normal answer: the task stays on the chart without an assignee.

import { Popover } from 'radix-ui'
import { useState } from 'react'

import type { Person, ProjectTask } from '../../../../../shared/workbench'
import { AGENT_ASSIGNEE } from '../board/CardPanel'
import type { WorkbenchT } from '../i18n'

export function AssigneeMenu({
  task,
  draftPerson,
  people,
  disabled,
  t,
  onChange,
  onAddPeople
}: {
  task: ProjectTask
  draftPerson?: string | null
  people: Person[]
  disabled: boolean
  t: WorkbenchT
  onChange: (assignees: string[]) => void
  onAddPeople: () => void
}): React.JSX.Element {
  // The marks set since the last snapshot: a second tick must not be built on the old list.
  const [marked, setMarked] = useState<{ seen: string[]; ids: string[] } | null>(null)
  const chosen = marked?.seen === task.assignees ? marked.ids : task.assignees
  const mark = (ids: string[]): void => {
    setMarked({ seen: task.assignees, ids })
    onChange(ids)
  }
  const names = new Map<string, string>([
    ...people.map((person): [string, string] => [person.id, person.name]),
    [AGENT_ASSIGNEE, 'AECPilot']
  ])
  const ids = draftPerson ? [draftPerson] : chosen
  const label = ids.map((id) => names.get(id) ?? id).join(', ')
  return (
    <Popover.Root>
      <Popover.Trigger
        className="gantt-who"
        disabled={disabled}
        title={label || t('gantt.assign')}
        data-empty={label ? undefined : ''}
        data-testid="gantt-assign"
      >
        <span data-grow="">{label || t('gantt.assign')}</span>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content
          align="end"
          sideOffset={4}
          className="workbench-popover"
          data-testid="gantt-assign-menu"
        >
          {[...names].map(([id, name]) => (
            <label key={id} className="workbench-check">
              <input
                type="checkbox"
                checked={chosen.includes(id)}
                onChange={(event) =>
                  mark(event.target.checked ? [...chosen, id] : chosen.filter((one) => one !== id))
                }
              />
              {name}
            </label>
          ))}
          <Popover.Close className="workbench-link" onClick={onAddPeople}>
            {t('gantt.addPeople')}
          </Popover.Close>
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  )
}
