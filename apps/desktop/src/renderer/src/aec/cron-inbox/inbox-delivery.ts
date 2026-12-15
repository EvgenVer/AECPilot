// Results of routines go to the Inbox (task T126, UR69).
//
// The core files a run into the Inbox only when the job says `deliver: inbox`. A job the agent
// makes in a chat gets that by default (`cron/inbox.py`, `default_deliver`); a job made on the
// routines page or from a template does not: their sheet sends `local` («kept in Runs only»)
// when nothing is ticked, and a template sends `origin` — the chat it was set up from, which a
// page does not have. Both mean «no destination was chosen», so a new job without one goes to
// the Inbox. An edit is left as it is: unticking «Inbox» on an existing job is a choice.
//
// A script-only job writes no session and the core refuses `inbox` for it, so it stays local.

export const INBOX_TARGET = 'inbox'

const NOWHERE = new Set(['', 'local', 'origin'])

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

const undecided = (deliver: unknown): boolean =>
  deliver === undefined ||
  deliver === null ||
  (typeof deliver === 'string' && NOWHERE.has(deliver.trim().toLowerCase()))

/** The body of a routine's create call with the Inbox as the default destination. */
export function withInboxDelivery(path: string, body: unknown): unknown {
  if (!isRecord(body)) return body
  if (path.split('?')[0].endsWith('/blueprints/instantiate')) {
    const values = isRecord(body.values) ? body.values : {}
    return undecided(values.deliver)
      ? { ...body, values: { ...values, deliver: INBOX_TARGET } }
      : body
  }
  if (body.no_agent === true || !undecided(body.deliver)) return body
  return { ...body, deliver: INBOX_TARGET }
}

/** `GET /api/cron/delivery-targets` does not name the Inbox, so the sheet could not show it.
 *  The visible name comes from the catalog (`cron.deliveryLabels.inbox`). */
export function withInboxTarget(answer: unknown): unknown {
  if (!isRecord(answer) || !Array.isArray(answer.targets)) return answer
  if (answer.targets.some((target) => isRecord(target) && target.id === INBOX_TARGET)) return answer
  const inbox = { id: INBOX_TARGET, name: 'Inbox', home_target_set: true, home_env_var: null }
  return { ...answer, targets: [inbox, ...answer.targets] }
}
