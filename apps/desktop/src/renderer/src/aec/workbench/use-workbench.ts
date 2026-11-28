// The project's tasks as a window sees them (tasks T100–T101, decision 0025).
//
// The main process owns the files; a window holds a snapshot and re-reads it on every
// `tasks:changed` — its own change, another window's, the agent's or a file edited
// outside all arrive the same way, so every open window shows the same thing.

import { useCallback, useEffect, useState } from 'react'

import type { WorkbenchSnapshot } from '../../../../shared/workbench'

export type WorkbenchState =
  | { phase: 'loading' }
  | { phase: 'error'; error: string }
  | { phase: 'ready'; snapshot: WorkbenchSnapshot }

export function useWorkbench(): { state: WorkbenchState; reload: () => Promise<void> } {
  const [state, setState] = useState<WorkbenchState>({ phase: 'loading' })

  const reload = useCallback(async () => {
    const reply = await window.aecpilot.tasksSnapshot()
    setState(
      reply.ok ? { phase: 'ready', snapshot: reply.value } : { phase: 'error', error: reply.error }
    )
  }, [])

  useEffect(() => {
    let alive = true
    let pending = false
    const refresh = (): void => {
      // Changes come in bursts (a bulk edit, a folder event): one read per burst.
      if (pending) return
      pending = true
      queueMicrotask(() => {
        pending = false
        if (alive) void reload()
      })
    }
    refresh()
    const stop = window.aecpilot.onTasksChanged(refresh)
    return () => {
      alive = false
      stop()
    }
  }, [reload])

  return { state, reload }
}

/** Today in the person's time zone, as the task files write dates. */
export function localToday(now = new Date()): string {
  const pad = (value: number): string => String(value).padStart(2, '0')
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`
}

/** How a card's due date reads: past, within three days, or nothing to say. */
export function dueState(due: string, done: boolean, today: string): 'overdue' | 'soon' | null {
  if (!due || done) return null
  if (due < today) return 'overdue'
  const days = (Date.parse(`${due}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / 86_400_000
  return days <= 3 ? 'soon' : null
}
