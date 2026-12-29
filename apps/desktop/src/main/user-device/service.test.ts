// The module as the main process sees it (task T132): which requests it answers itself, what
// reaches a window, what the other machine learns about this computer.
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { DeviceHost } from './descriptor'
import { UserDeviceService, type DeviceRequest } from './service'

const HOST: DeviceHost = {
  appRoot: 'C:\\AECPilot',
  appVersion: '0.4.0',
  arch: 'x64',
  env: {},
  findOnPath: () => null,
  home: 'C:\\Users\\Инженер',
  hostname: 'LAPTOP',
  isFile: () => false,
  platform: 'win32',
  readdir: () => [],
  release: '10.0.26300',
  tmpdir: 'C:\\Temp',
  toolsDirs: [],
  username: 'Инженер',
  version: 'Windows 10 Pro'
}

let dir: string
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'aec-device-'))
})
afterEach(() => rmSync(dir, { force: true, recursive: true }))

function setup(machine: null | string = 'ssh:server') {
  const state = {
    machine,
    refuse: '',
    sources: async (): Promise<string[]> => ['D:\\Нормы']
  }
  const responses: [string, unknown][] = []
  const declared: unknown[] = []
  const changed = vi.fn()
  const service = new UserDeviceService({
    changed,
    declare: async (device) => {
      if (state.refuse && state.refuse in device) {
        throw new Error(`device.${state.refuse}: Extra inputs are not permitted`)
      }
      declared.push(device)
    },
    host: () => HOST,
    machine: () => state.machine,
    profileNames: async () => ['default', 'coder', 'smeta'],
    respond: (id, response) => responses.push([id, response]),
    sources: () => state.sources(),
    userDataDir: dir
  })
  const deviceId = service.state().descriptor.device_id
  const shown: DeviceRequest[] = []
  const send = async (method: string, params: Record<string, unknown>): Promise<boolean> => {
    const own = service.handle(
      {
        id: 'r1',
        method,
        params: { device_id: deviceId, profile: 'coder', session_id: 's1', ...params }
      },
      (question) => shown.push(question)
    )
    await new Promise((resolve) => setTimeout(resolve, 0))
    return own
  }
  return { changed, declared, deviceId, responses, send, service, shown, state }
}

const settled = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0))

describe('what the other machine is told', () => {
  it('nobody is turned on: the install id and nothing about the computer', async () => {
    const { declared, deviceId, service } = setup()
    await service.connected()
    expect(declared).toEqual([{ device_id: deviceId, mode: 'off' }])
  })

  it('one agent is turned on: the computer, with every other agent named as Off', async () => {
    const { declared, service } = setup()
    service.setMode('coder', 'always')
    await settled()
    expect(declared.at(-1)).toMatchObject({
      connection_id: 'ssh:server',
      cwd: '/c/Users/Инженер',
      hostname: 'LAPTOP',
      mode: 'ask',
      off_profiles: ['default', 'smeta'],
      on_profiles: ['coder'],
      os_version: 'Windows 11 Pro (build 10.0.26300)'
    })
  })

  it('a server on core 1.0 refuses the list of agents that are on and is told without it', async () => {
    const { declared, service, state } = setup()
    state.refuse = 'on_profiles'
    service.setMode('coder', 'always')
    await settled()
    expect(declared).toHaveLength(1)
    expect(declared[0]).toMatchObject({ off_profiles: ['default', 'smeta'] })
    expect(declared[0]).not.toHaveProperty('on_profiles')
  })

  it('the core of this computer is told nothing', async () => {
    const { declared, service } = setup(null)
    await service.connected()
    service.setMode('coder', 'always')
    await settled()
    expect(declared).toEqual([])
    expect(service.state().agents).toEqual({})
  })
})

describe('the setting', () => {
  it('is saved, survives a restart, and belongs to the machine it was given for', () => {
    const first = setup()
    first.service.setMode('coder', 'ask')
    expect(first.changed).toHaveBeenCalledTimes(1)
    expect(setup().service.state().agents).toEqual({ '["ssh:server","coder"]': 'ask' })
    expect(setup('ssh:other').service.state().agents).toEqual({})
    expect(setup().deviceId).toBe(first.deviceId)
  })

  it('follows a renamed agent and leaves nothing for a newcomer under the old name', () => {
    const { service } = setup()
    service.setMode('coder', 'always')
    expect(service.forgetAgent('coder', 'writer').agents).toEqual({
      '["ssh:server","writer"]': 'always'
    })
    expect(service.forgetAgent('writer').agents).toEqual({})
  })

  it('a broken file reads as Off for everyone', () => {
    writeFileSync(join(dir, 'user-device.json'), '{"agents":{"x":"always"},', 'utf8')
    const { deviceId, service } = setup()
    expect(service.state().agents).toEqual({})
    expect(readFileSync(join(dir, 'user-device.json'), 'utf8')).toContain(deviceId)
  })
})

describe('which requests reach a window', () => {
  it('a question of another kind is not ours', async () => {
    const { send, shown } = setup()
    expect(await send('approval', {})).toBe(false)
    expect(shown).toEqual([])
  })

  it('Off: main answers, the window never hears of it', async () => {
    const { responses, send, shown } = setup()
    expect(await send('device.authorize', { summary: 'Run a command: ls', tool: 'terminal' })).toBe(
      true
    )
    expect(responses).toEqual([['r1', { result: { denied: true, reason: 'off' } }]])
    expect(shown).toEqual([])
  })

  it('«Всегда» and a source: the card says so in words, with the whole command under it', async () => {
    const { responses, send, service, shown } = setup()
    service.setMode('coder', 'always')
    await send('device.authorize', {
      detail: 'rm /d/Нормы/a.pdf\necho done',
      summary: 'Run a command in /c/work: rm /d/Нормы/a.pdf',
      tool: 'terminal'
    })
    expect(responses).toEqual([])
    expect(shown[0]).toMatchObject({
      method: 'device.authorize',
      params: {
        detail: 'rm /d/Нормы/a.pdf\necho done',
        summary:
          'Действие затрагивает папку-источник «D:\\Нормы» — источники только для чтения. Папка: /c/work. Выполнить команду: rm /d/Нормы/a.pdf'
      }
    })
    const question = shown[0].params
    expect(service.windowAuthorize(question)).toEqual({ ok: true, result: { ask: true } })
    expect(service.grant('coder', 's1', 'once')).toMatchObject({ ok: true })
    expect(service.answered('r1', { denied: true })).toBe(true)
    expect(service.answered('r1', { denied: true })).toBe(false)
    expect(service.grant('coder', 's1', 'once')).toMatchObject({ ok: false })
  })

  it('commands never go to a window; without Git Bash the agent is told what is missing', async () => {
    const { responses, send, service, shown } = setup()
    service.setMode('coder', 'always')
    await send('device.authorize', { detail: 'ls', summary: 'Run a command: ls', tool: 'terminal' })
    const { result } = responses[0][1] as { result: { grant: string } }
    await send('device.exec', { command: 'ls', exec_id: 'x', grant: result.grant })
    await settled()
    expect(responses[1][1]).toMatchObject({
      error: { code: 4500, message: expect.stringContaining('Git for Windows') }
    })
    expect(shown).toEqual([])
  })

  const LS = { detail: 'ls', summary: 'Run a command: ls', tool: 'terminal' }

  it('the list of sources cannot be read: the person is asked, whatever the mode', async () => {
    const { send, service, shown, state } = setup()
    service.setMode('coder', 'always')
    state.sources = () => Promise.reject(new Error('no answer'))
    await send('device.authorize', LS)
    expect(shown[0].params.summary).toContain('прочитать не удалось')
  })

  function slowSources() {
    const made = setup()
    made.service.setMode('coder', 'ask')
    let read = (): void => undefined
    made.state.sources = () => new Promise((resolve) => (read = () => resolve([])))
    return { ...made, read: () => read() }
  }

  it('a question withdrawn while the sources are read is not shown', async () => {
    const { read, send, service, shown } = slowSources()
    await send('device.authorize', LS)
    service.closeQuestion('r1')
    read()
    await settled()
    expect(shown).toEqual([])
  })

  it('a command cancelled while the sources are read does not start', async () => {
    const { read, responses, send } = slowSources()
    await send('device.exec', { command: 'ls', exec_id: 'x', grant: 'any' })
    expect(responses).toEqual([])
    expect(await send('device.cancel', { exec_id: 'x' })).toBe(true)
    expect(responses[0][1]).toEqual({ result: { cancelled: true } })
    read()
    await settled()
    expect(responses[1][1]).toMatchObject({ error: { message: 'The command was cancelled.' } })
  })

  it('a lost connection ends its questions', async () => {
    const { send, service, shown } = setup()
    service.setMode('coder', 'ask')
    await send('device.authorize', LS)
    expect(shown).toHaveLength(1)
    service.disconnected()
    expect(service.windowAuthorize(shown[0].params)).toMatchObject({ result: { denied: true } })
    expect(service.grant('coder', 's1', 'session')).toMatchObject({ ok: false })
  })

  it('another machine is connected: what was allowed before is gone', async () => {
    const { send, service, shown, state } = setup()
    service.setMode('coder', 'ask')
    await send('device.authorize', { detail: 'ls', summary: 'Run a command: ls', tool: 'terminal' })
    expect(shown).toHaveLength(1)
    state.machine = 'ssh:other'
    await service.connected()
    state.machine = 'ssh:server'
    expect(service.grant('coder', 's1', 'once')).toMatchObject({ ok: false })
  })
})
