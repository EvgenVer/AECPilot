// The project's people (UR58, task T102): name, roles, colour and days away. Roles are
// what the planner matches tasks against; days away are not planned. Saved to
// `tasks/people.yaml` by the main process.

import { useState } from 'react'

import { Button } from '../../donor/components/ui/button'
import { Input } from '../../donor/components/ui/input'
import type { Person } from '../../../../shared/workbench'

import type { WorkbenchT } from './i18n'

/** «2026-12-14 – 2026-12-18; 2026-12-31» → ranges; what does not read is dropped. */
export function parseAway(text: string): { from: string; to: string }[] {
  const date = /\d{4}-\d{2}-\d{2}/g
  return text
    .split(/[;,\n]/)
    .map((part) => part.match(date) ?? [])
    .filter((found) => found.length > 0)
    .map((found) => ({ from: found[0], to: found[1] ?? found[0] }))
}

export function formatAway(away: Person['away']): string {
  return (away ?? [])
    .map((range) => (range.from === range.to ? range.from : `${range.from} – ${range.to}`))
    .join('; ')
}

export function PeoplePanel({
  people,
  t,
  onClose
}: {
  people: Person[]
  t: WorkbenchT
  onClose: () => void
}): React.JSX.Element {
  const [name, setName] = useState('')
  const [error, setError] = useState<string | null>(null)

  const save = async (next: Person[]): Promise<void> => {
    const reply = await window.aecpilot.tasksSetPeople(next)
    setError(reply.ok ? null : reply.error)
  }
  const change = (id: string, patch: Partial<Person>): void =>
    void save(people.map((person) => (person.id === id ? { ...person, ...patch } : person)))

  return (
    <aside
      className="border-border bg-background flex w-80 shrink-0 flex-col gap-2 overflow-y-auto border-l p-3 text-xs"
      data-testid="people-panel"
    >
      <div className="flex items-center">
        <h2 className="text-sm font-semibold">{t('people')}</h2>
        <Button size="sm" variant="ghost" className="ml-auto" onClick={onClose}>
          ✕
        </Button>
      </div>
      {error ? (
        <p className="text-destructive" role="alert">
          {error}
        </p>
      ) : null}
      {people.map((person) => (
        <div
          key={`${person.id}-${person.name}-${person.roles.join()}-${formatAway(person.away)}`}
          className="border-border flex flex-col gap-1.5 rounded-md border p-2"
          data-testid="person"
        >
          <div className="flex items-center gap-1.5">
            <input
              type="color"
              aria-label="color"
              value={person.color}
              className="h-7 w-8 shrink-0 cursor-pointer rounded border-0 bg-transparent p-0"
              onChange={(event) => change(person.id, { color: event.target.value })}
            />
            <Input
              aria-label={t('personName')}
              defaultValue={person.name}
              onBlur={(event) => {
                const value = event.target.value.trim()
                if (value && value !== person.name) change(person.id, { name: value })
              }}
            />
            <Button
              size="sm"
              variant="ghost"
              aria-label={t('remove')}
              onClick={() => {
                if (window.confirm(t('personRemoveConfirm', person.name)))
                  void save(people.filter((one) => one.id !== person.id))
              }}
            >
              ✕
            </Button>
          </div>
          <Input
            aria-label={t('roles')}
            placeholder={t('rolesHint')}
            defaultValue={person.roles.join(', ')}
            onBlur={(event) => {
              const roles = event.target.value
                .split(',')
                .map((role) => role.trim())
                .filter(Boolean)
              if (roles.join(',') !== person.roles.join(',')) change(person.id, { roles })
            }}
          />
          <Input
            aria-label={t('away')}
            placeholder={t('awayHint')}
            defaultValue={formatAway(person.away)}
            onBlur={(event) => {
              const away = parseAway(event.target.value)
              if (formatAway(away) !== formatAway(person.away)) change(person.id, { away })
            }}
          />
        </div>
      ))}
      <form
        className="flex gap-1.5"
        onSubmit={(event) => {
          event.preventDefault()
          const value = name.trim()
          if (!value) return
          void save([...people, { id: '', name: value, roles: [], color: '' }])
          setName('')
        }}
      >
        <Input
          placeholder={t('personName')}
          value={name}
          data-testid="person-new-name"
          onChange={(event) => setName(event.target.value)}
        />
        <Button size="sm" type="submit">
          {t('addPerson')}
        </Button>
      </form>
    </aside>
  )
}
