import { describe, expect, it } from 'vitest'

import { submitAsWindow } from './inbox-reply'

describe('a message to a server over SSH', () => {
  it('is sent as a window’s, and the word is taken back even after a refusal', async () => {
    const calls: string[] = []
    const socket = {
      request: async (method: string, params?: unknown) =>
        void calls.push(`${method} ${JSON.stringify(params)}`)
    }
    await submitAsWindow(socket, async () => void calls.push('submit'))
    expect(calls).toEqual([
      'client.capabilities {"desktop_local":true}',
      'submit',
      'client.capabilities {"desktop_local":false}'
    ])
    await expect(submitAsWindow(socket, () => Promise.reject(new Error('no')))).rejects.toThrow()
    expect(calls.at(-1)).toContain('false')
  })

  it('goes out to a core that does not know the word', async () => {
    const socket = { request: () => Promise.reject(new Error('unknown')) }
    expect(await submitAsWindow(socket, async () => 7)).toBe(7)
  })
})
