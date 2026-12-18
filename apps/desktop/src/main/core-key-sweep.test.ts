import { describe, expect, it, vi } from 'vitest'

import {
  forgettingKeys,
  type KeySweepDeps,
  restForgetsKey,
  restStoresKey,
  sweepingKeys
} from './core-key-sweep'

/** The core's env file, as its routes show it. */
function core(file: Record<string, string>, endpoints: () => unknown = () => ({})) {
  const kept: Record<string, string> = {}
  const restart = vi.fn(async () => undefined)
  const deps: KeySweepDeps = {
    async ask(method, path, body) {
      const key = (body as { key?: string })?.key ?? ''
      if (path === '/api/providers/custom-endpoints') return endpoints()
      if (path === '/api/env/reveal') return { key, value: file[key] }
      if (method === 'DELETE') return void delete file[key]
      return Object.fromEntries(
        Object.entries(file).map(([name, value]) => [
          name,
          {
            is_set: true,
            redacted_value: `…${value.slice(-4)}`,
            category: 'custom',
            channel_managed: name.startsWith('TELEGRAM')
          }
        ])
      )
    },
    store(name, value) {
      if (value === null) delete kept[name]
      else kept[name] = value
      return true
    },
    stored: () => Object.keys(kept),
    restart,
    notStored: () => 'not stored'
  }
  return { deps, kept, restart }
}

describe('a key the core writes by itself', () => {
  it.each([
    ['POST', '/api/providers/custom-endpoints?profile=kr', { name: 'a', api_key: 'sk-1' }, true],
    ['POST', '/api/model/set', { provider: 'custom', api_key: 'sk-1' }, true],
    ['PUT', '/api/memory/providers/mem0/config', { values: { api_key: 'x' } }, true],
    ['PUT', '/api/tools/toolsets/web/env', { env: { TAVILY_API_KEY: 'x' } }, true],
    ['POST', '/api/mcp/servers', { name: 'a', bearer_token: 'x' }, true],
    ['POST', '/api/mcp/servers', { name: 'a', env: {} }, false],
    ['POST', '/api/model/set', { provider: 'openai', model: 'a' }, false],
    ['POST', '/api/model/set', { provider: 'custom', api_key: '' }, false],
    ['POST', '/api/providers/custom-endpoints', { api_key: '${HERMES_CUSTOM_A_API_KEY}' }, false],
    ['GET', '/api/providers/custom-endpoints', undefined, false]
  ])('%s %s %j → %s', (method, path, body, expected) => {
    expect(restStoresKey(method, path, body)).toBe(expected)
  })

  it('is moved to our store and erased from the core folder', async () => {
    const file: Record<string, string> = { OTHER_API_KEY: 'mine', TELEGRAM_BOT_TOKEN: 't' }
    const { deps, kept, restart } = core(file)
    const answer = await sweepingKeys(deps, async () => {
      file.HERMES_CUSTOM_AB12_API_KEY = 'sk-custom'
      file.TELEGRAM_BOT_TOKEN = 'changed'
      return { ok: true }
    })
    expect(answer).toEqual({ ok: true })
    expect(kept).toEqual({ HERMES_CUSTOM_AB12_API_KEY: 'sk-custom' })
    expect(file).toEqual({ OTHER_API_KEY: 'mine', TELEGRAM_BOT_TOKEN: 'changed' })
    expect(restart).toHaveBeenCalledOnce()
  })

  it('restarts nothing when no key landed', async () => {
    const { deps, restart } = core({ OTHER_API_KEY: 'mine' })
    await sweepingKeys(deps, async () => undefined)
    expect(restart).not.toHaveBeenCalled()
  })

  it('is erased and reported when it could not be encrypted', async () => {
    const file: Record<string, string> = {}
    const { deps } = core(file)
    deps.store = () => false
    await expect(
      sweepingKeys(deps, async () => void (file.HERMES_CUSTOM_A_API_KEY = 'sk'))
    ).rejects.toThrow('not stored')
    expect(file).toEqual({})
  })
})

describe('a custom address taken away', () => {
  it('is recognised by the route or by the emptied key', () => {
    expect(restForgetsKey('DELETE', '/api/providers/custom-endpoints/lab', undefined)).toBe(true)
    expect(restForgetsKey('POST', '/api/providers/custom-endpoints', { api_key: '' })).toBe(true)
    expect(restForgetsKey('POST', '/api/providers/custom-endpoints', { name: 'a' })).toBe(false)
  })

  it('takes only its own key out of our store', async () => {
    const row = (name: string) => ({ api_key_preview: `\${${name}}` })
    let rows = [
      row('HERMES_CUSTOM_A_API_KEY'),
      row('HERMES_CUSTOM_B_API_KEY'),
      row('OPENAI_API_KEY')
    ]
    const { deps, kept } = core({}, () => ({ endpoints: rows }))
    for (const name of ['HERMES_CUSTOM_A_API_KEY', 'HERMES_CUSTOM_B_API_KEY', 'OPENAI_API_KEY']) {
      deps.store(name, 'x')
    }
    await forgettingKeys(deps, async () => void (rows = [rows[1]]))
    expect(Object.keys(kept)).toEqual(['HERMES_CUSTOM_B_API_KEY', 'OPENAI_API_KEY'])
  })
})
