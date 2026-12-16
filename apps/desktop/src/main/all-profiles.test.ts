// Found by the live run of T128: with specialists made, the sidebar's «all profiles» list was
// refused — a gateway ticket names one profile.
import { describe, expect, it } from 'vitest'

import { readAllProfiles, spansAllProfiles } from './all-profiles'
import { routeProfileName } from './local-gateway'

const SIDEBAR = '/api/profiles/sessions/sidebar?recents_profile=all&recents_limit=2'
const PROFILES = ['default', 'kr']

describe('which requests span every profile', () => {
  it.each([
    ['GET', SIDEBAR, true],
    ['GET', '/api/profiles/sessions/sidebar?recents_profile=kr', false],
    ['GET', '/api/profiles/sessions?profile=all', true],
    ['GET', '/api/cron/jobs', true],
    ['GET', '/api/cron/jobs?profile=kr', false],
    ['POST', '/api/cron/jobs', false],
    ['GET', '/api/profiles/projects/tree', true],
    ['GET', '/api/profiles', false]
  ])('%s %s → %s', (method, path, spans) => {
    expect(spansAllProfiles(method, path)).toBe(spans)
  })
})

describe('one read per profile, put together', () => {
  it('every read names one profile, and the ticket is asked for the same one', async () => {
    const asked: string[] = []
    const answer = (await readAllProfiles('GET', SIDEBAR, PROFILES, async (profile, path) => {
      asked.push(path)
      expect(routeProfileName(`http://127.0.0.1${path}`, 'GET')).toBe(profile)
      return {
        recents: { sessions: [{ id: `s-${profile}`, profile, last_active: asked.length }] }
      }
    })) as { recents: { sessions: Array<{ id: string }> } }

    expect(asked).toHaveLength(2)
    expect(answer.recents.sessions.map(({ id }) => id)).toEqual(['s-kr', 's-default'])
  })

  it('a profile that cannot be read is named as failed, the others stay', async () => {
    const answer = (await readAllProfiles('GET', SIDEBAR, PROFILES, async (profile) => {
      if (profile === 'kr') throw new Error('нет доступа')
      return { recents: { sessions: [{ id: 'a', profile }] } }
    })) as { profiles_failed: Record<string, unknown>; recents: { sessions: unknown[] } }

    expect(answer.recents.sessions).toHaveLength(1)
    expect(Object.keys(answer.profiles_failed)).toEqual(['kr'])
  })

  it('the routine list holds the jobs of every specialist', async () => {
    const jobs = await readAllProfiles('GET', '/api/cron/jobs', PROFILES, async (profile) => [
      { id: `j-${profile}` }
    ])
    expect(jobs).toEqual([{ id: 'j-default' }, { id: 'j-kr' }])
  })

  it('when nothing can be read the request fails with the reasons', async () => {
    await expect(
      readAllProfiles('GET', '/api/cron/jobs', PROFILES, async () => {
        throw new Error('нет доступа')
      })
    ).rejects.toThrow('kr: нет доступа')
  })
})
