import { describe, expect, it } from 'vitest'

import { keepTrying, worthRepeating } from './keep-trying'

describe('waiting for a server out of reach', () => {
  it('goes on with longer pauses until it answers', async () => {
    const pauses: number[] = []
    let left = 8
    await keepTrying(
      async () => ((left -= 1) > 0 ? 'again' : 'done'),
      () => true,
      async (ms) => void pauses.push(ms / 1000)
    )
    expect(pauses).toEqual([3, 5, 10, 20, 40, 60, 60])
  })

  it('stops when another connection was chosen meanwhile', async () => {
    let attempts = 0
    await keepTrying(
      async () => {
        attempts += 1
        return 'again'
      },
      () => attempts < 2,
      async () => undefined
    )
    expect(attempts).toBe(2)
  })

  it('a refusal is not repeated', () => {
    expect(worthRepeating('timeout')).toBe(true)
    expect(worthRepeating('unreachable')).toBe(true)
    for (const error of [
      'auth-failed',
      'host-key-changed',
      'update-required',
      'unknown',
      undefined
    ])
      expect(worthRepeating(error)).toBe(false)
  })
})
