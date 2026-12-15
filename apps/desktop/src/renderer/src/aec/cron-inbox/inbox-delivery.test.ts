import { describe, expect, it } from 'vitest'

import { withInboxDelivery, withInboxTarget } from './inbox-delivery'

const JOBS = '/api/cron/jobs?profile=default'
const BLUEPRINTS = '/api/cron/blueprints/instantiate?profile=default'

describe('withInboxDelivery (T126, UR69)', () => {
  it('sends a new routine without a destination to the Inbox', () => {
    for (const deliver of [undefined, '', 'local', 'origin']) {
      expect(withInboxDelivery(JOBS, { prompt: 'x', deliver })).toEqual({
        prompt: 'x',
        deliver: 'inbox'
      })
    }
  })

  it('keeps a destination the person chose', () => {
    const body = { prompt: 'x', deliver: 'telegram' }
    expect(withInboxDelivery(JOBS, body)).toBe(body)
  })

  it('leaves a script-only job alone: it has no session to file', () => {
    const body = { script: 'x.py', no_agent: true, deliver: 'local' }
    expect(withInboxDelivery(JOBS, body)).toBe(body)
  })

  it('fills the slot of a template', () => {
    expect(
      withInboxDelivery(BLUEPRINTS, {
        blueprint: 'b',
        values: { time: '08:00', deliver: 'origin' }
      })
    ).toEqual({ blueprint: 'b', values: { time: '08:00', deliver: 'inbox' } })
    expect(withInboxDelivery(BLUEPRINTS, { blueprint: 'b' })).toEqual({
      blueprint: 'b',
      values: { deliver: 'inbox' }
    })
    const chosen = { blueprint: 'b', values: { deliver: 'email' } }
    expect(withInboxDelivery(BLUEPRINTS, chosen)).toBe(chosen)
  })
})

describe('withInboxTarget', () => {
  it('offers the Inbox once', () => {
    const answer = { targets: [{ id: 'local', name: 'Local' }] }
    const once = withInboxTarget(answer) as { targets: { id: string }[] }
    expect(once.targets.map((target) => target.id)).toEqual(['inbox', 'local'])
    expect(withInboxTarget(once)).toBe(once)
  })

  it('passes a malformed answer through', () => {
    expect(withInboxTarget(null)).toBeNull()
  })
})
