// Routines made in version 0.2 report to the Inbox (stage 6 review, UR69).
//
// There was no Inbox then: a routine without a messenger was saved as `local`, which meant «only
// in its run history» because nothing else existed. Once, at the first start of this version, such
// routines are pointed at the Inbox; after that `local` is the person's own choice and stays.
// A script-only job writes no session and the core refuses `inbox` for it.

import { existsSync, mkdirSync } from 'node:fs'
import { dirname } from 'node:path'

import { writeFileAtomicSync } from './atomic-file'

type Ask = (method: 'GET' | 'PUT', path: string, body?: unknown) => Promise<unknown>

interface Job {
  id: string
  deliver?: unknown
  no_agent?: unknown
}

const isOldLocal = (job: unknown): job is Job => {
  if (typeof job !== 'object' || job === null) return false
  const { deliver, id, no_agent: scriptOnly } = job as Partial<Job>
  return typeof id === 'string' && scriptOnly !== true && (deliver === 'local' || !deliver)
}

/** Returns how many routines were moved; null — it was done at an earlier start. */
export async function moveRoutinesToInbox(
  doneFile: string,
  profiles: () => Promise<readonly string[]>,
  ask: Ask
): Promise<null | number> {
  if (existsSync(doneFile)) return null
  let moved = 0
  for (const profile of await profiles()) {
    const query = `?profile=${encodeURIComponent(profile)}`
    const answer = await ask('GET', `/api/cron/jobs${query}`)
    const jobs = Array.isArray(answer) ? answer : (answer as { jobs?: unknown } | null)?.jobs
    if (!Array.isArray(jobs)) throw new Error('unexpected answer of the routines list')
    for (const job of jobs.filter(isOldLocal)) {
      await ask('PUT', `/api/cron/jobs/${encodeURIComponent(job.id)}${query}`, {
        updates: { deliver: 'inbox' }
      })
      moved += 1
    }
  }
  mkdirSync(dirname(doneFile), { recursive: true })
  writeFileAtomicSync(doneFile, JSON.stringify({ moved }))
  return moved
}
