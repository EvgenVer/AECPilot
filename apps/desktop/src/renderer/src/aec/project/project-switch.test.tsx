// Full review 2026-12-02 (M13). A document tab names its file relative to the project, so
// a tab left open across a project switch would show and save the same path of the new one.

import { afterEach, describe, expect, it, vi } from 'vitest'

import { $tabs, closeAllDocuments, openDocument } from '../viewers/viewer-store'
import { registerProjectPage } from './register'

afterEach(() => {
  closeAllDocuments()
})

describe('project switch', () => {
  it('closes every document tab of the previous project', () => {
    type Listener = (project: { name: string; vaultPath: string }) => void
    const listener: { opened: Listener | null } = { opened: null }
    Object.defineProperty(window, 'aecpilot', {
      configurable: true,
      value: {
        getCurrentProject: vi.fn().mockResolvedValue(null),
        onProjectOpened: (cb: Listener) => {
          listener.opened = cb
          return () => undefined
        }
      }
    })
    registerProjectPage()
    openDocument({ locator: {}, relPath: 'wiki/index.md' })
    expect($tabs.get()).toHaveLength(1)

    listener.opened?.({ name: 'Б', vaultPath: 'D:/Б' })

    expect($tabs.get()).toHaveLength(0)

    // A rename arrives through the same event (task T125) and leaves the tabs alone.
    openDocument({ locator: {}, relPath: 'wiki/index.md' })
    listener.opened?.({ name: 'Б — корпус 2', vaultPath: 'D:/Б' })
    expect($tabs.get()).toHaveLength(1)
  })
})
