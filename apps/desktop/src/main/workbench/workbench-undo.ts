// «Undo the agent's changes of this request» from the journal (task T99, decision 0025).
//
// Each journal line holds who changed what, with the state before and after. To undo
// a request, every object it touched (a task, the people list, the board) goes back
// to its state before the request's FIRST change of it. An object someone else
// changed after the request's LAST change of it — the person, a file edited outside,
// another request — is a conflict: undoing it would silently throw their change
// away, so the caller asks first (decision 0025) and leaves it alone on «no».
// Pure functions; the service reads the journal and writes the result.

import type { JournalEntry } from './task-service'

export interface UndoStep {
  kind: JournalEntry['kind']
  /** The task id; absent for the people list and the board. */
  id?: string
  /** The state to go back to; null means «did not exist» (the request created it). */
  before: unknown
  /** The request's own last state of it; null means the request deleted it. */
  after: unknown
  conflict: boolean
  /** A name for a person to read in the dialog. */
  label: string
}

export interface AgentRequestSummary {
  request: string
  text: string
  at: string
  changes: { kind: JournalEntry['kind']; id?: string; label: string }[]
}

function keyOf(entry: Pick<JournalEntry, 'kind' | 'id'>): string {
  return entry.kind === 'task' || entry.kind === 'canvas'
    ? `${entry.kind}:${entry.id ?? ''}`
    : entry.kind
}

/** The object a step puts back: what the person agrees to overwrite is named by it. */
export function stepKey(step: Pick<UndoStep, 'kind' | 'id'>): string {
  return keyOf(step)
}

export interface UndoLabels {
  people: string
  board: string
  /** Task T106: how a canvas is named, e.g. «Холст «%s»». */
  canvas?: string
}

function labelOf(entry: JournalEntry, labels: UndoLabels): string {
  if (entry.kind === 'people') return labels.people
  if (entry.kind === 'board') return labels.board
  if (entry.kind === 'canvas') return (labels.canvas ?? '%s').replace('%s', entry.id ?? '')
  const title = (state: unknown): string =>
    state && typeof state === 'object' ? String((state as { title?: unknown }).title ?? '') : ''
  return title(entry.after) || title(entry.before) || entry.id || ''
}

/** A journal line written by the agent in `request` — not by undoing it. */
function ofRequest(entry: JournalEntry, request: string): boolean {
  return entry.actor === 'agent' && entry.request === request && !entry.undoOf
}

function undoing(entry: JournalEntry, request: string): boolean {
  return entry.undoOf === request
}

export function planUndo(
  entries: readonly JournalEntry[],
  request: string,
  labels: UndoLabels
): UndoStep[] {
  const steps = new Map<string, UndoStep & { first: number; last: number }>()
  entries.forEach((entry, index) => {
    if (!ofRequest(entry, request)) return
    const key = keyOf(entry)
    const step = steps.get(key)
    if (step) {
      step.after = entry.after
      step.last = index
      step.label = labelOf(entry, labels)
    } else {
      steps.set(key, {
        kind: entry.kind,
        ...(entry.id ? { id: entry.id } : {}),
        before: entry.before,
        after: entry.after,
        conflict: false,
        label: labelOf(entry, labels),
        first: index,
        last: index
      })
    }
  })
  const done = new Set<string>()
  for (const [key, step] of steps) {
    const later = entries.slice(step.last + 1).filter((entry) => keyOf(entry) === key)
    // Already put back by an earlier undo of this request: nothing left to do.
    if (later.some((entry) => undoing(entry, request))) done.add(key)
    // Full review 2026-12-02 (M11): the undo puts back the state before the request's FIRST
    // change, so a person's write anywhere after that one — between two of the agent's
    // changes too — is lost by it, and is a conflict to ask about.
    const since = entries.slice(step.first + 1).filter((entry) => keyOf(entry) === key)
    step.conflict = since.some((entry) => !ofRequest(entry, request) && !undoing(entry, request))
  }
  // An object the request created and then deleted again needs nothing.
  return [...steps.entries()]
    .filter(([key, step]) => !done.has(key) && !(step.before === null && step.after === null))
    .map(([, { first: _first, last: _last, ...step }]) => step)
}

/** The agent's requests that changed something, newest first. */
export function summarizeRequests(
  entries: readonly JournalEntry[],
  limit: number,
  labels: UndoLabels
): AgentRequestSummary[] {
  const byRequest = new Map<string, AgentRequestSummary>()
  for (const entry of entries) {
    if (entry.actor !== 'agent' || !entry.request) continue
    let summary = byRequest.get(entry.request)
    if (!summary) {
      summary = { request: entry.request, text: entry.requestText ?? '', at: entry.at, changes: [] }
      byRequest.set(entry.request, summary)
    }
    summary.at = entry.at
    if (!summary.text && entry.requestText) summary.text = entry.requestText
    const key = keyOf(entry)
    if (!summary.changes.some((change) => keyOf(change) === key)) {
      summary.changes.push({
        kind: entry.kind,
        ...(entry.id ? { id: entry.id } : {}),
        label: labelOf(entry, labels)
      })
    }
  }
  return [...byRequest.values()].sort((a, b) => b.at.localeCompare(a.at)).slice(0, limit)
}

/** Review T107: the journal keeps the agent's last `keep` requests and everything after
 *  the first line of the oldest of them — what «Правки агента» lists and what an undo of
 *  any of them reads for conflicts. Older lines are dropped. Returns the first index to
 *  keep (0 when nothing is dropped). */
export function journalKeepFrom(entries: readonly JournalEntry[], keep: number): number {
  const first = new Map<string, number>()
  entries.forEach((entry, index) => {
    if (entry.actor === 'agent' && entry.request && !entry.undoOf && !first.has(entry.request)) {
      first.set(entry.request, index)
    }
  })
  // Full review 2026-12-02 (L14): lines older than the oldest kept request are dropped
  // whoever wrote them. Trimming used to start only past `keep` agent requests, so in a
  // project where the agent rarely edits tasks the person's edits (whole tasks, before
  // and after) piled up without end; nothing reads a line older than the oldest request.
  if (first.size === 0) return entries.length
  const starts = [...first.values()].sort((a, b) => a - b)
  return starts[Math.max(0, starts.length - keep)]
}
