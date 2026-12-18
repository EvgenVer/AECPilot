// Task T131 (decision 0030): the commands a client sends over SSH and how their answers are read.
import { describe, expect, it } from 'vitest'

import {
  attachCommand,
  parseAttachAnswer,
  parseShellProbe,
  readTicketsHello,
  remoteAddress,
  ticketsCommand
} from './ssh-gateway-pure'
import type { SshTarget } from './ssh-pure'

const TARGET: SshTarget = {
  host: 'office',
  user: 'ivan',
  port: null,
  identityFile: '',
  remoteHermesPath: '',
  remoteProfile: ''
}

const ENDPOINT = {
  profile_id: 'C:\\Users\\ivan\\aec',
  instance_id: 'i1',
  authority_epoch: 1,
  runtime_protocol: 1,
  api_origin: 'http://127.0.0.1:51234',
  capabilities: ['session-authority-v1'],
  supervisor: 'none'
}

describe('which shell answers on that machine', () => {
  it.each([
    ['"AECSHELL|Windows_NT|$env:OS|"', 'cmd'],
    ['AECSHELL|%OS%|Windows_NT|', 'powershell'],
    ['AECSHELL|%OS%|:OS|', 'posix'],
    ['Welcome to office!\r\nAECSHELL|%OS%|:OS|\r\n', 'posix'],
    ['', null],
    ['AECSHELL|%OS%||', null]
  ])('%j → %s', (stdout, shell) => {
    expect(parseShellProbe(stdout)).toBe(shell)
  })
})

describe('the attach command', () => {
  it('an AECPilot server is asked, never started; a Hermes is started when it is not running', () => {
    for (const shell of ['cmd', 'powershell', 'posix'] as const) {
      const command = attachCommand(shell, TARGET)
      const [server, hermes] = command.split('AECCORE=hermes')
      expect(server).toContain('core.cmd')
      expect(server, 'its gateway would come up without the model keys').not.toContain('--start')
      expect(hermes).toContain('gateway attach --start --json')
    }
  })

  it('«check the connection» starts nothing anywhere', () => {
    for (const shell of ['cmd', 'powershell', 'posix'] as const) {
      const command = attachCommand(shell, TARGET, { start: false })
      expect(command).not.toContain('--start')
      expect(command).toContain('--version')
    }
  })

  it('a path from the settings is the only core asked', () => {
    const command = attachCommand('posix', { ...TARGET, remoteHermesPath: '~/my tools/hermes' })
    expect(command).not.toContain('core.cmd')
    expect(command, 'the home folder there, not here').toContain('"$HOME"/')
  })

  it('always names the profile: those commands follow the saved active one otherwise', () => {
    expect(attachCommand('cmd', TARGET)).toContain('--profile default')
    expect(attachCommand('cmd', { ...TARGET, remoteProfile: 'kr' })).toContain('--profile kr')
    const byFolder = attachCommand('cmd', { ...TARGET, remoteProfile: 'D:\\hermes home' })
    expect(byFolder).toContain('set "HERMES_HOME=D:\\hermes home"')
    expect(byFolder).toContain('--profile default')
  })

  it('a path cannot bring a command of its own', () => {
    for (const path of ['a" & calc & "', '%COMSPEC%', 'a\nb']) {
      expect(() => attachCommand('cmd', { ...TARGET, remoteHermesPath: path })).toThrow()
    }
    const quoted = attachCommand('posix', { ...TARGET, remoteHermesPath: "a'; calc; '" })
    expect(quoted).not.toMatch(/[^\\']'; calc/)
  })

  // Stage 6 review (S5): PowerShell closes a single-quoted string with these as well.
  it('typographic quotes do not end the line PowerShell reads', () => {
    const line = attachCommand('powershell', { ...TARGET, remoteHermesPath: 'C:\\O\u2019N; calc' })
    expect(line).toContain('O\u2019\u2019N')
  })

  it('tickets come from the core the attach found', () => {
    expect(ticketsCommand('cmd', TARGET, { kind: 'server' })).toBe(
      'call .aecpilot\\core.cmd --profile default gateway tickets --serve --json'
    )
    expect(ticketsCommand('posix', TARGET, { kind: 'hermes' })).toContain(
      'hermes --profile default gateway tickets --serve --json'
    )
  })
})

describe('the attach answer', () => {
  const answer = (payload: unknown, core = 'server'): string =>
    `AECCORE=${core}\r\nHermes Agent v1.0.3\r\n${JSON.stringify(payload)}\r\n`

  it('a ready gateway', () => {
    expect(parseAttachAnswer(answer({ state: 'ready', endpoint: ENDPOINT }))).toMatchObject({
      kind: 'ready',
      core: { kind: 'server' },
      endpoint: { instance_id: 'i1' },
      version: 'Hermes Agent v1.0.3'
    })
    expect(remoteAddress(ENDPOINT)).toEqual({ host: '127.0.0.1', port: 51234 })
  })

  it('an address that is not the loopback of that machine is refused', () => {
    const far = { ...ENDPOINT, api_origin: 'http://10.0.0.5:80' }
    expect(() => parseAttachAnswer(answer({ state: 'ready', endpoint: far }))).toThrow()
  })

  it('a gateway waiting for its turn to end before a restart can be joined', () => {
    const payload = { state: 'draining', reason_code: 'restart_wait', endpoint: ENDPOINT }
    expect(parseAttachAnswer(answer(payload)).kind).toBe('ready')
  })

  it('no gateway, a refusal and no core are three different answers', () => {
    expect(parseAttachAnswer(answer({ state: 'absent' })).kind).toBe('absent')
    expect(
      parseAttachAnswer(
        answer({
          state: 'incompatible',
          reason_code: 'x',
          message: 'gateway incompatible: x\nmore'
        })
      )
    ).toMatchObject({ kind: 'refused', message: 'gateway incompatible: x', retry: false })
    expect(parseAttachAnswer('AECCORE=hermes\r\n')).toMatchObject({
      kind: 'none',
      core: { kind: 'hermes' }
    })
  })
})

describe('the hello of the ticket command', () => {
  const hello = (over: object): string =>
    JSON.stringify({ type: 'hello', protocol: 1, endpoint: { instance_id: 'i1' }, ...over })

  it('is accepted only for the gateway the attach found', () => {
    expect(readTicketsHello(hello({}), ENDPOINT)).toEqual({ ok: true })
    expect(readTicketsHello(hello({ endpoint: { instance_id: 'i2' } }), ENDPOINT).ok).toBe(false)
    expect(readTicketsHello(hello({ protocol: 2 }), ENDPOINT).ok).toBe(false)
    expect(
      readTicketsHello(JSON.stringify({ type: 'error', error: { message: 'gone' } }), ENDPOINT)
    ).toEqual({ ok: false, error: 'Gateway ticket channel refused: gone' })
  })
})
