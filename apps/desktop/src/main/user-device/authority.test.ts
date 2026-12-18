// The judge of commands an agent of another machine sends here (task T132, UR73). The first
// half is the donor's own list of refusals; the second is what our product adds.
import { describe, expect, it } from 'vitest'

import {
  DEVICE_NOT_THIS,
  DEVICE_REFUSED,
  userDeviceAgentKey,
  type UserDeviceMode
} from '../../shared/user-device'
import { CHAT_TTL_MS, PERMIT_TTL_MS, UserDeviceAuthority } from './authority'
import type { DeviceExecOutcome, DeviceExecSpec } from './executor'
import { namedSources } from './source-guard'

const DEVICE = 'device-aaaa-1111'
const SERVER = 'ssh:me@server'
const SOURCE = 'D:\\Нормы'
const OTHER = 'E:\\Изыскания'
const key = (profile: string, machine = SERVER): string =>
  userDeviceAgentKey({ connectionId: machine, profile })

function setup(agents: Record<string, UserDeviceMode> = {}, machine: null | string = SERVER) {
  let clock = 1_000_000
  const state = { machine }
  const ran: DeviceExecSpec[] = []
  const stopped: string[] = []
  const waiting = new Map<string, (outcome: DeviceExecOutcome) => void>()
  const judge = new UserDeviceAuthority({
    agents,
    deviceId: DEVICE,
    execHost: () => ({ env: {}, isWindows: true, spawnCwd: 'C:\\Users\\me' }),
    machine: () => state.machine,
    namedSources: (texts) => namedSources(texts, [SOURCE, OTHER], 'C:\\Users\\me'),
    now: () => clock,
    run: (spec) => {
      ran.push(spec)
      const ok = { exit_code: 0, output: 'ran\n', truncated: false }
      const done = spec.command.includes('sleep')
        ? new Promise<DeviceExecOutcome>((resolve) => waiting.set(spec.command, resolve))
        : Promise.resolve(ok)
      return {
        cancel: () => {
          stopped.push(spec.command)
          waiting.get(spec.command)?.({ ...ok, exit_code: 130 })
        },
        done
      }
    },
    shell: () => 'bash.exe'
  })
  let question = 0
  const ask = (
    detail: string,
    profile: null | string = 'coder',
    session = 's1',
    call: null | string = null
  ) =>
    judge.authorize(`q${++question}`, {
      detail,
      device_id: DEVICE,
      profile,
      session_id: session,
      summary: `Run a command: ${detail}`,
      tool: 'terminal',
      tool_call_id: call
    })
  const permitOf = (verdict: ReturnType<typeof ask>): string => {
    if (!('answer' in verdict) || !verdict.answer.ok) throw new Error('no permit')
    return verdict.answer.result.grant ?? ''
  }
  /** The person clicks the card of question *id* (the last one): a permit, then the answer. */
  const allow = (scope: 'once' | 'session' = 'once', id = `q${question}`): string => {
    const answer = judge.grant('coder', 's1', scope)
    if (!answer.ok) throw new Error(answer.message)
    judge.answered(id, answer.result.grant)
    return answer.result.grant ?? ''
  }
  const exec = (grant: string, command = 'echo ran', more: Record<string, unknown> = {}) =>
    judge.exec({
      command,
      device_id: DEVICE,
      exec_id: `x-${Math.random()}`,
      grant,
      profile: 'coder',
      session_id: 's1',
      ...more
    })
  return {
    advance: (ms: number) => (clock += ms),
    allow,
    ask,
    exec,
    judge,
    permitOf,
    ran,
    state,
    stopped
  }
}

const REFUSED = { code: DEVICE_REFUSED, ok: false }

describe('who may run a command here', () => {
  it('an agent nobody set is Off: nothing is asked and nothing runs', async () => {
    const { ask, exec, judge, ran } = setup()
    expect(ask('ls')).toEqual({ answer: { ok: true, result: { denied: true, reason: 'off' } } })
    expect(judge.grant('coder', 's1', 'once')).toMatchObject(REFUSED)
    expect(await exec('made-up')).toMatchObject(REFUSED)
    expect(ran).toEqual([])
  })

  it('an agent the request does not name is Off, whatever the others are', () => {
    const { ask } = setup({ [key('coder')]: 'always' })
    expect(ask('ls', null)).toEqual({
      answer: { ok: true, result: { denied: true, reason: 'off' } }
    })
  })

  it('a mode given on one machine does not follow to another, nor to this computer', () => {
    const { ask, judge, state } = setup({ [key('coder')]: 'always' })
    expect('answer' in ask('ls') && judge.modeFor('coder')).toBe('always')
    state.machine = 'ssh:me@other'
    expect(judge.modeFor('coder')).toBe('off')
    expect(judge.agents).toEqual({})
    state.machine = null
    expect(judge.modeFor('coder')).toBe('off')
  })

  it('«Спрашивать»: the person is asked, and a command runs after their answer', async () => {
    const { allow, ask, exec } = setup({ [key('coder')]: 'ask' })
    expect(ask('ls')).toEqual({ ask: true, source: null })
    expect(await exec(allow())).toEqual({
      ok: true,
      result: { exit_code: 0, output: 'ran\n', truncated: false }
    })
  })

  it('a permit is made only for a question main has put and that is still open', () => {
    const { ask, judge } = setup({ [key('coder')]: 'ask' })
    expect(judge.grant('coder', 's1', 'session')).toMatchObject(REFUSED)
    ask('ls')
    expect(judge.grant('coder', 's2', 'once')).toMatchObject(REFUSED)
    judge.closeQuestion('q1')
    expect(judge.grant('coder', 's1', 'once')).toMatchObject(REFUSED)
  })

  it('a permit that did not answer an open question of its chat covers nothing', async () => {
    const { ask, exec, judge, ran } = setup({ [key('coder')]: 'ask' })
    const grant = (): unknown => {
      const answer = judge.grant('coder', 's1', 'session')
      return answer.ok ? answer.result.grant : null
    }
    ask('ls')
    ask('ls', 'coder', 's2')
    const unsent = grant() as string
    expect(await exec(unsent)).toMatchObject(REFUSED)
    judge.answered('q2', unsent)
    expect(await exec(unsent)).toMatchObject(REFUSED)
    // Nor is the chat allowed by it.
    expect(ask('pwd')).toEqual({ ask: true, source: null })
    judge.dropQuestions()
    expect(judge.grant('coder', 's1', 'session')).toMatchObject(REFUSED)
    expect(ran).toEqual([])
  })

  it("refuses an expired permit, another chat's, another agent's, a released and a made-up one", async () => {
    const { advance, allow, ask, exec, judge } = setup({
      [key('coder')]: 'ask',
      [key('other')]: 'ask'
    })
    ask('ls')
    const permit = allow()
    expect(await exec(permit, 'ls', { session_id: 's2' })).toMatchObject(REFUSED)
    expect(await exec(permit, 'ls', { profile: 'other' })).toMatchObject(REFUSED)
    expect(await exec('made-up')).toMatchObject(REFUSED)
    expect(await exec(permit)).toMatchObject({ ok: true })
    judge.release({ device_id: DEVICE, grant: permit, profile: 'coder', session_id: 's1' })
    expect(await exec(permit)).toMatchObject(REFUSED)
    ask('ls')
    const late = allow()
    advance(PERMIT_TTL_MS + 1)
    expect(await exec(late)).toMatchObject(REFUSED)
  })

  it('declines a request for another computer', async () => {
    const { allow, ask, exec } = setup({ [key('coder')]: 'ask' })
    ask('ls')
    expect(await exec(allow(), 'ls', { device_id: 'someone-else' })).toMatchObject({
      code: DEVICE_NOT_THIS
    })
  })

  it('«Разрешить для этого чата» holds for that chat and that working day', () => {
    const { advance, allow, ask } = setup({ [key('coder')]: 'ask' })
    ask('ls')
    allow('session')
    expect(ask('pwd')).toHaveProperty('answer.ok', true)
    expect(ask('pwd', 'coder', 's2')).toEqual({ ask: true, source: null })
    advance(CHAT_TTL_MS + 1)
    expect(ask('pwd')).toEqual({ ask: true, source: null })
  })

  it('Off revokes permits and stops what the agent is running; another agent is left alone', async () => {
    const { ask, exec, judge, permitOf, stopped } = setup({
      [key('coder')]: 'always',
      [key('other')]: 'always'
    })
    const permit = permitOf(ask('ls'))
    const mine = exec(permit, 'sleep mine')
    const other = exec(permitOf(ask('ls', 'other')), 'sleep other', { profile: 'other' })
    judge.adopt(judge.withMode('coder', 'off'))
    expect(stopped).toEqual(['sleep mine'])
    expect(await mine).toMatchObject({ result: { exit_code: 130 } })
    expect(await exec(permit)).toMatchObject(REFUSED)
    judge.reset()
    expect(await other).toMatchObject({ result: { exit_code: 130 } })
  })

  it('a running command is cancelled only by its own chat, and its id is not reused', async () => {
    const { ask, exec, judge, permitOf } = setup({ [key('coder')]: 'always' })
    const pending = exec(permitOf(ask('ls')), 'sleep 1', { exec_id: 'one' })
    expect(await exec(permitOf(ask('ls')), 'ls', { exec_id: 'one' })).toMatchObject(REFUSED)
    const cancel = (session: string) =>
      judge.cancel({ device_id: DEVICE, exec_id: 'one', profile: 'coder', session_id: session })
    expect(cancel('s2')).toEqual({ ok: true, result: { cancelled: false } })
    expect(cancel('s1')).toEqual({ ok: true, result: { cancelled: true } })
    expect(await pending).toMatchObject({ result: { exit_code: 130 } })
  })
})

describe('source folders stay read-only (N3) when nobody is asked', () => {
  it('«Всегда»: an action without a source goes through, one that names a source waits', async () => {
    const { allow, ask, exec, permitOf, ran } = setup({ [key('coder')]: 'always' })
    expect(await exec(permitOf(ask('ls')), 'ls')).toMatchObject({ ok: true })
    expect(ask('rm -rf /d/Нормы/a')).toEqual({ ask: true, source: SOURCE })
    expect(ran).toHaveLength(1)
    expect(await exec(allow(), 'rm -rf /d/Нормы/a')).toMatchObject({ ok: true })
  })

  it('the permit of one action does not cover the next: the core never holds one for the chat', () => {
    const { ask } = setup({ [key('coder')]: 'always' })
    expect(ask('ls')).toMatchObject({ answer: { result: { scope: 'once' } } })
  })

  it('a chat the person allowed whole is still asked about a source', () => {
    const { allow, ask } = setup({ [key('coder')]: 'ask' })
    ask('ls')
    allow('session')
    expect(ask('touch "D:\\Нормы\\a"')).toEqual({ ask: true, source: SOURCE })
  })

  it('a command about to run inside a source is held, and the repeated question names it', async () => {
    const { allow, ask, exec, permitOf, ran } = setup({ [key('coder')]: 'always' })
    const permit = permitOf(ask('rm a.pdf'))
    expect(await exec(permit, 'cd -- /d/Нормы || exit 126\nrm a.pdf')).toMatchObject(REFUSED)
    expect(await exec(permit, 'rm a.pdf')).toMatchObject(REFUSED)
    expect(ran).toEqual([])
    expect(ask('rm a.pdf')).toEqual({ ask: true, source: SOURCE })
    expect(await exec(allow(), 'cd -- /d/Нормы || exit 126\nrm a.pdf')).toMatchObject({ ok: true })
    expect(ask('ls')).toHaveProperty('answer')
  })

  it('«Спрашивать»: a card that named no source does not cover a command inside one', async () => {
    const { allow, ask, exec, ran } = setup({ [key('coder')]: 'ask' })
    expect(ask('rm a.pdf')).toEqual({ ask: true, source: null })
    expect(await exec(allow(), "cd -- '/d/Нормы'; rm a.pdf")).toMatchObject(REFUSED)
    expect(ran).toEqual([])
    expect(ask('rm a.pdf')).toEqual({ ask: true, source: SOURCE })
    expect(await exec(allow(), "cd -- '/d/Нормы'; rm a.pdf")).toMatchObject({ ok: true })
  })

  it('the warning goes to the action that was held, not to its neighbour', async () => {
    const { ask, exec, permitOf } = setup({ [key('coder')]: 'always' })
    const held = permitOf(ask('rm a.pdf', 'coder', 's1', 'call-1'))
    expect(await exec(held, 'cd /d/Нормы\nrm a.pdf')).toMatchObject(REFUSED)
    expect(ask('ls', 'coder', 's1', 'call-2')).toHaveProperty('answer')
    expect(ask('rm a.pdf', 'coder', 's1', 'call-1')).toEqual({ ask: true, source: SOURCE })
  })

  it('the folder a command is told to start in counts too', async () => {
    const { ask, exec, permitOf } = setup({ [key('coder')]: 'always' })
    expect(await exec(permitOf(ask('rm a')), 'rm a', { cwd: '/d/Нормы' })).toMatchObject(REFUSED)
  })

  // Stage 6 review (S6).
  it('one allowed source does not open another, and the next card names both', async () => {
    const { allow, ask, exec } = setup({ [key('coder')]: 'ask' })
    ask('rm /d/Нормы/a')
    const both = 'rm /d/Нормы/a; rm /e/Изыскания/b'
    expect(await exec(allow(), both)).toMatchObject(REFUSED)
    expect(ask('rm /d/Нормы/a')).toEqual({ ask: true, source: `${SOURCE}, ${OTHER}` })
    expect(await exec(allow(), both)).toMatchObject({ ok: true })
  })

  it('a script fed to the command is read too', async () => {
    const { ask, exec, permitOf } = setup({ [key('coder')]: 'always' })
    const permit = permitOf(ask('bash -s'))
    expect(await exec(permit, 'bash -s', { stdin: 'rm -rf /d/Нормы' })).toMatchObject(REFUSED)
  })
})
