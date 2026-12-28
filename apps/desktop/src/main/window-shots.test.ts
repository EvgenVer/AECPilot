import { describe, expect, it } from 'vitest'

import { createWindowShots, type ShotSource } from './window-shots'

const source = (id: string, name: string, empty = false): ShotSource => ({
  id,
  name,
  thumbnail: {
    isEmpty: () => empty,
    toPNG: () => Buffer.from(`png of ${name}`),
    resize: () => ({ toDataURL: () => `data:image/png;base64,${name}` })
  }
})

function stand(first: ShotSource[]) {
  const state = { now: 1000, sources: first }
  const shots = createWindowShots({
    sources: () => Promise.resolve(state.sources),
    ownIds: () => ['window:7:1'],
    now: () => state.now
  })
  return { shots, state }
}

describe('a picture of another window (T150)', () => {
  it('offers the windows by name, without ours and without nameless ones', async () => {
    const { shots } = stand([
      source('window:1:0', 'План.dwg — AutoCAD'),
      source('window:7:0', 'AECPilot'),
      source('window:9:0', '  ')
    ])
    expect((await shots.list()).map((window) => window.name)).toEqual(['План.dwg — AutoCAD'])
  })

  it('captures the chosen window; the picture is kept until it is released', async () => {
    const { shots } = stand([source('window:1:0', 'А'), source('window:2:0', 'Б')])
    const [, second] = await shots.list()
    const result = await shots.capture(second.id)
    if (!result.ok) throw new Error('not captured')
    expect(shots.read(result.shotId)).toEqual({ name: 'Б', png: Buffer.from('png of Б') })
    shots.release(result.shotId)
    expect(shots.read(result.shotId)).toBeNull()
  })

  it('refuses a window that was not offered, closed, or replaced by another one', async () => {
    const { shots, state } = stand([source('window:1:0', 'А')])
    expect(await shots.capture('window:1:0')).toEqual({ ok: false })

    const [closed] = await shots.list()
    state.sources = []
    expect(await shots.capture(closed.id)).toEqual({ ok: false })

    state.sources = [source('window:1:0', 'А')]
    const [replaced] = await shots.list()
    state.sources = [source('window:1:0', 'Банк')]
    expect(await shots.capture(replaced.id)).toEqual({ ok: false })
  })

  it('refuses a window that gives no picture', async () => {
    const { shots } = stand([source('window:1:0', 'Свёрнутое', true)])
    const [only] = await shots.list()
    expect(await shots.capture(only.id)).toEqual({ ok: false })
  })

  it('a list and a picture get old', async () => {
    const { shots, state } = stand([source('window:1:0', 'А')])
    const [late] = await shots.list()
    state.now += 60_001
    expect(await shots.capture(late.id)).toEqual({ ok: false })

    const [again] = await shots.list()
    const result = await shots.capture(again.id)
    if (!result.ok) throw new Error('not captured')
    state.now += 10 * 60_000 + 1
    expect(shots.read(result.shotId)).toBeNull()
  })
})
