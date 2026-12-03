// Full review 2026-12-02 (L23): the first read of a run's state and the subscription to
// its events race; an answer that comes back after an event must not undo the event.

import { describe, expect, it } from 'vitest'

import { followState } from './follow-state'

interface Run {
  running: boolean
}

function source(): {
  get: () => Promise<Run>
  resolveGet: (run: Run) => void
  subscribe: (listener: (run: Run) => void) => () => void
  emit: (run: Run) => void
  listening: () => boolean
} {
  let resolveGet: (run: Run) => void = () => {}
  let listener: ((run: Run) => void) | null = null
  return {
    get: () => new Promise((resolve) => (resolveGet = resolve)),
    resolveGet: (run) => resolveGet(run),
    subscribe: (next) => {
      listener = next
      return () => (listener = null)
    },
    emit: (run) => listener?.(run),
    listening: () => listener !== null
  }
}

const tick = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0))

describe('followState', () => {
  it('an event that came before the first answer wins over it', async () => {
    const state = source()
    const seen: Run[] = []
    const events: Run[] = []
    followState(
      state.get,
      state.subscribe,
      (run) => seen.push(run),
      (run) => events.push(run)
    )

    state.emit({ running: false })
    state.resolveGet({ running: true })
    await tick()

    expect(seen).toEqual([{ running: false }])
    expect(events).toEqual([{ running: false }])
  })

  it('without an event the first answer is shown; later events follow', async () => {
    const state = source()
    const seen: Run[] = []
    followState(state.get, state.subscribe, (run) => seen.push(run))

    state.resolveGet({ running: true })
    await tick()
    state.emit({ running: false })

    expect(seen).toEqual([{ running: true }, { running: false }])
  })

  it('after the screen closed nothing is set and the subscription is gone', async () => {
    const state = source()
    const seen: Run[] = []
    const stop = followState(state.get, state.subscribe, (run) => seen.push(run))

    stop()
    state.resolveGet({ running: true })
    await tick()

    expect(seen).toEqual([])
    expect(state.listening()).toBe(false)
  })
})
