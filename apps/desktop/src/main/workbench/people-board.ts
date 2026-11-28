// `tasks/people.yaml` and `tasks/board.yaml` (task T98, decision 0025, UR58–UR60).
//
// people.yaml — who works on the project: a name, roles (what the planner of T102
// matches tasks against) and a colour for the board and the Gantt chart.
// board.yaml — the board's columns: one per task status, with its label, colour,
// order and whether it is hidden. Both files are hand-editable YAML; what cannot be
// read falls back to the defaults instead of failing the board.

import { parse as parseYaml, stringify as stringifyYaml } from 'yaml'

import { DEFAULT_STATUSES } from '../../shared/vendor/dotpm/types'
import type { Board, BoardColumn, Person } from '../../shared/workbench'

export type { Board, BoardColumn, Person } from '../../shared/workbench'

const HEX = /^#[0-9a-fA-F]{6}$/

/** Muted colours that read on both themes; `#rrggbb`, the form a colour input takes. */
const PALETTE = [
  '#8b72be',
  '#79b58d',
  '#c47070',
  '#b8a06b',
  '#6b9ab8',
  '#b87aa8',
  '#7aa8a0',
  '#a8876b',
  '#8a94a0',
  '#9a8bd0'
]

/** The colour a person gets when the file names none: stable for the same name. */
export function colorFor(name: string): string {
  let hash = 0
  for (let i = 0; i < name.length; i += 1) hash = (hash * 31 + name.charCodeAt(i)) >>> 0
  return PALETTE[hash % PALETTE.length]
}

function strings(raw: unknown): string[] {
  if (!Array.isArray(raw)) return []
  return raw.filter((item): item is string => typeof item === 'string' && item.trim() !== '')
}

function readYaml(content: string): unknown {
  try {
    return parseYaml(content)
  } catch {
    return null
  }
}

export function parsePeople(content: string): Person[] {
  const data = readYaml(content) as { people?: unknown } | null
  const list = Array.isArray(data?.people) ? data.people : []
  const seen = new Set<string>()
  const people: Person[] = []
  for (const entry of list) {
    if (!entry || typeof entry !== 'object') continue
    const record = entry as Record<string, unknown>
    const name = typeof record.name === 'string' ? record.name.trim() : ''
    if (!name) continue
    const id = typeof record.id === 'string' && record.id.trim() ? record.id.trim() : name
    if (seen.has(id)) continue
    seen.add(id)
    const color = typeof record.color === 'string' && HEX.test(record.color) ? record.color : ''
    const person: Person = {
      id,
      name,
      roles: strings(record.roles),
      color: color || colorFor(name)
    }
    const away = awayRanges(record.away)
    if (away.length) person.away = away
    people.push(person)
  }
  return people
}

const DATE = /^\d{4}-\d{2}-\d{2}$/

/** `away: [{from, to}]` — valid date pairs only, `from` not after `to`. */
function awayRanges(raw: unknown): { from: string; to: string }[] {
  if (!Array.isArray(raw)) return []
  const out: { from: string; to: string }[] = []
  for (const entry of raw) {
    if (!entry || typeof entry !== 'object') continue
    const { from, to } = entry as Record<string, unknown>
    // YAML reads an unquoted date as a Date: take its day back.
    const day = (value: unknown): string =>
      value instanceof Date
        ? value.toISOString().slice(0, 10)
        : typeof value === 'string'
          ? value
          : ''
    const a = day(from)
    const b = day(to) || a
    if (DATE.test(a) && DATE.test(b) && a <= b) out.push({ from: a, to: b })
  }
  return out
}

export function serializePeople(people: readonly Person[]): string {
  return stringifyYaml({
    people: people.map(({ id, name, roles, color, away }) => {
      const ranges = awayRanges(away)
      return ranges.length ? { id, name, roles, color, away: ranges } : { id, name, roles, color }
    })
  })
}

/** The default columns: dotpm's statuses with labels in the interface language. */
export function defaultBoard(labels: Record<string, string>): Board {
  return {
    columns: DEFAULT_STATUSES.map((status) => ({
      ...status,
      label: labels[status.id] ?? status.label,
      hidden: false
    }))
  }
}

export function parseBoard(content: string, fallback: Board): Board {
  const data = readYaml(content) as { columns?: unknown } | null
  if (!Array.isArray(data?.columns)) return fallback
  const seen = new Set<string>()
  const columns: BoardColumn[] = []
  for (const entry of data.columns) {
    if (!entry || typeof entry !== 'object') continue
    const record = entry as Record<string, unknown>
    const id = typeof record.id === 'string' ? record.id.trim() : ''
    if (!id || seen.has(id)) continue
    seen.add(id)
    const known = fallback.columns.find((column) => column.id === id)
    const color = typeof record.color === 'string' && HEX.test(record.color) ? record.color : ''
    columns.push({
      id,
      label:
        typeof record.label === 'string' && record.label.trim()
          ? record.label
          : (known?.label ?? id),
      color: color || known?.color || '#8a94a0',
      icon: typeof record.icon === 'string' ? record.icon : '',
      complete: typeof record.complete === 'boolean' ? record.complete : (known?.complete ?? false),
      hidden: record.hidden === true
    })
  }
  return columns.length ? { columns } : fallback
}

export function serializeBoard(board: Board): string {
  return stringifyYaml({
    columns: board.columns.map(({ id, label, color, icon, complete, hidden }) => ({
      id,
      label,
      color,
      ...(icon ? { icon } : {}),
      complete,
      ...(hidden ? { hidden } : {})
    }))
  })
}
