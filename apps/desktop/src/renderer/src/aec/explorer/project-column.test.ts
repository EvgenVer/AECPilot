// @vitest-environment jsdom
// Task T162 (UR89): the project column and the donor's side panel are folded one without the other.
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

type Store = typeof import('../../donor/components/pane-shell/tree/store')
type Column = typeof import('./project-column')

const group = (id: string, ...panes: string[]) => ({
  active: panes[0],
  id,
  panes,
  type: 'group' as const
})
const OURS = ['aec-explorer', 'aec-viewer', 'aec-btw']

async function load(): Promise<{ column: Column; store: Store }> {
  vi.resetModules()
  const store = await import('../../donor/components/pane-shell/tree/store')
  const { $shellChoice } = (await import('../../donor/store/shell-variant')) as unknown as {
    $shellChoice?: { set: (v: string) => void }
  }
  $shellChoice?.set('portal')
  store.$layoutTree.set({
    children: [
      group('left', 'sessions'),
      group('chat', 'workspace'),
      group('side', 'portal-overview'),
      group('ours', ...OURS)
    ],
    id: 'root',
    orientation: 'row',
    type: 'split',
    weights: [1, 3, 1, 1]
  } as never)
  store.$collapsedTreeSides.set(new Set())
  const column = await import('./project-column')
  column.bindProjectColumn()
  return { column, store }
}
const hidden = (store: Store): string[] => OURS.filter((id) => store.$hiddenTreePanes.get().has(id))

describe('project column', () => {
  // The first load of the donor's store takes longer than one test may.
  beforeAll(async () => void (await load()), 90_000)
  beforeEach(() => window.localStorage.clear())

  it('stays when the donor folds the whole side', async () => {
    const { column, store } = await load()
    column.projectOpened()
    store.setTreeSideCollapsed('right', true)
    expect(store.$collapsedTreeSides.get().has('right')).toBe(false)
    expect(column.$projectColumnShown.get()).toBe(true)
  })

  it('goes alone, and leaves the side as it is', async () => {
    const { column, store } = await load()
    column.projectOpened()
    column.toggleProjectColumn()
    expect(hidden(store)).toEqual(OURS)
    expect(store.$hiddenTreePanes.get().has('portal-overview')).toBe(false)
    expect(store.$collapsedTreeSides.get().size).toBe(0)
  })

  it('a closed column survives a restart and the next project', async () => {
    const first = await load()
    first.column.projectOpened()
    first.column.hideProjectColumn()
    const { column, store } = await load()
    expect(hidden(store)).toEqual(OURS)
    column.projectOpened()
    expect(column.$projectColumnShown.get()).toBe(false)
  })

  it('a request to see one of its tabs brings the column back', async () => {
    const { column, store } = await load()
    column.projectOpened()
    column.hideProjectColumn()
    store.revealTreePane('aec-viewer')
    expect(hidden(store)).toEqual([])
    expect(column.$projectColumnShown.get()).toBe(true)
  })

  it('the absent terminal is never counted as an open tool', async () => {
    const { store } = await load()
    expect(store.$hiddenTreePanes.get().has('terminal')).toBe(true)
    store.setTreePaneHidden('terminal', false)
    expect(store.$hiddenTreePanes.get().has('terminal')).toBe(true)
  })

  it('a folded side stays folded while no project has been opened', async () => {
    const { store } = await load()
    store.setTreeSideCollapsed('right', true)
    expect(store.$collapsedTreeSides.get().has('right')).toBe(true)
  })
})
