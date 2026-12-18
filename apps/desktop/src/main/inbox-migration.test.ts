import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { afterEach, describe, expect, it } from 'vitest'

import { moveRoutinesToInbox } from './inbox-migration'

const dirs: string[] = []
afterEach(() => dirs.splice(0).forEach((dir) => rmSync(dir, { recursive: true, force: true })))
const doneFile = (): string => {
  const dir = mkdtempSync(join(tmpdir(), 'aec-inbox-'))
  dirs.push(dir)
  return join(dir, 'inbox-migration.json')
}

describe('routines of version 0.2', () => {
  it('the ones that reported nowhere go to the Inbox, once', async () => {
    const done = doneFile()
    const puts: string[] = []
    const ask = async (method: string, path: string, body?: unknown): Promise<unknown> => {
      if (method === 'PUT') return void puts.push(`${path} ${JSON.stringify(body)}`)
      return path.endsWith('=kr')
        ? [{ id: 'c', deliver: 'local' }]
        : [
            { id: 'a', deliver: 'local' },
            { id: 'script', deliver: 'local', no_agent: true },
            { id: 'bot', deliver: 'telegram' },
            { id: 'chat', deliver: 'origin' }
          ]
    }
    const profiles = async (): Promise<string[]> => ['default', 'kr']
    expect(await moveRoutinesToInbox(done, profiles, ask)).toBe(2)
    expect(puts).toEqual([
      '/api/cron/jobs/a?profile=default {"updates":{"deliver":"inbox"}}',
      '/api/cron/jobs/c?profile=kr {"updates":{"deliver":"inbox"}}'
    ])
    expect(await moveRoutinesToInbox(done, profiles, ask)).toBeNull()
    expect(puts).toHaveLength(2)
  })

  it('is tried again at the next start when the core refused', async () => {
    const done = doneFile()
    const refuse = async (): Promise<never> => Promise.reject(new Error('no'))
    await expect(moveRoutinesToInbox(done, async () => ['default'], refuse)).rejects.toThrow()
    expect(await moveRoutinesToInbox(done, async () => [], refuse)).toBe(0)
  })
})
