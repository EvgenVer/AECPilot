// Adapted from Hermes Desktop (MIT) `apps/desktop/electron/crash-recovery-notice.test.ts`
// at d8778557d325ba4ad5c7da02ec9717c7e7b72e66 (v1.1.2). Changes: the reload budget case.

import { describe, expect, it } from 'vitest'

import {
  createCrashRecoveryTracker,
  createReloadBudget,
  type RunStateStore
} from './crash-recovery-notice'

function memoryStore(initial: string | null = null): RunStateStore & { text: string | null } {
  const store = {
    text: initial,
    read: () => store.text,
    write: (text: string) => {
      store.text = text
    }
  }

  return store
}

describe('crash recovery notice', () => {
  it('tells the next launch once when the previous run never reached a normal quit', () => {
    const store = memoryStore()
    const first = createCrashRecoveryTracker({ store, version: '1.0.0', now: () => 100 })

    first.beginRun()
    expect(first.take()).toEqual([])
    // Process dies here. An early Linux relaunch exits before tracking its own run.
    createCrashRecoveryTracker({ store, version: '1.0.1' }).markCleanExit()

    const second = createCrashRecoveryTracker({ store, version: '1.0.1', now: () => 200 })
    second.beginRun()
    expect(second.take()).toEqual([
      { kind: 'previous-run-unclean', startedAt: 100, version: '1.0.0' }
    ])
    expect(second.take()).toEqual([])

    second.markCleanExit()
    const third = createCrashRecoveryTracker({ store, version: '1.0.1' })
    third.beginRun()
    expect(third.take()).toEqual([])
  })

  it('records a recovered renderer once and ignores deliberate teardown reasons', () => {
    const tracker = createCrashRecoveryTracker({
      store: memoryStore('garbage'),
      version: '1.0.0',
      now: () => 5
    })

    tracker.beginRun()
    tracker.recordRendererGone('clean-exit')
    tracker.recordRendererGone('launch-failed')
    expect(tracker.take()).toEqual([])

    tracker.recordRendererGone('crashed')
    tracker.recordRendererGone('killed')
    expect(tracker.take()).toEqual([{ kind: 'renderer-recovered', reason: 'killed', at: 5 }])
    expect(tracker.take()).toEqual([])
  })

  it('reloads three times a minute and then asks', () => {
    let now = 0
    const decide = createReloadBudget(() => now)
    expect([decide('crashed'), decide('oom'), decide('killed')]).toEqual([
      'reload',
      'reload',
      'reload'
    ])
    expect(decide('crashed')).toBe('spent')
    now = 60_000
    expect(decide('crashed')).toBe('reload')
    expect(decide('launch-failed')).toBe('spent')
  })
})
