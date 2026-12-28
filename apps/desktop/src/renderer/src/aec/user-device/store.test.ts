// @vitest-environment jsdom
// The window half of «Работа агента на этом компьютере» (review T146): a card never outlives its
// question, and one press sends one answer.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { userDeviceAgentKey, type UserDeviceState } from '../../../../shared/user-device'
import { $deviceConsents, type DeviceConsentRequest } from '../../donor/store/device-consents'
import {
  hasOpenServerRequest,
  rememberServerRequest,
  resetServerRequestsForTests
} from '../../donor/store/server-requests'
import {
  $userDevice,
  answerDeviceConsent,
  clearDeviceConsent,
  parkDeviceConsent,
  setUserDeviceMode
} from './store'

const state = (mode?: 'always' | 'ask'): UserDeviceState =>
  ({
    agents: mode ? { [userDeviceAgentKey({ profile: 'coder' })]: mode } : {},
    descriptor: { device_id: 'pc' }
  }) as unknown as UserDeviceState

const bridge = {
  forgetAgent: vi.fn(),
  grant: vi.fn(),
  onChanged: vi.fn(() => () => undefined),
  setMode: vi.fn(),
  state: vi.fn()
}
const respond = vi.fn()
const settled = vi.fn()
let stopped = false

function park(id = 'q1'): DeviceConsentRequest {
  rememberServerRequest({
    id,
    method: 'device.authorize',
    params: {},
    respond,
    fail: vi.fn()
  } as never)
  const card = {
    agent: { profile: 'coder' },
    gone: () => stopped || !hasOpenServerRequest(id),
    params: {},
    requestId: id,
    sessionId: 's1',
    settled,
    summary: 'dir'
  } as unknown as DeviceConsentRequest
  parkDeviceConsent(card)
  return card
}

beforeEach(() => {
  vi.clearAllMocks()
  stopped = false
  bridge.state.mockResolvedValue(state('ask'))
  bridge.grant.mockResolvedValue({ ok: true, result: { grant: 'g1' } })
  ;(window as unknown as { aecpilot: unknown }).aecpilot = { userDevice: bridge }
})
afterEach(() => {
  $deviceConsents.set([])
  $userDevice.set(null)
  resetServerRequestsForTests()
})

describe('the consent card', () => {
  it('a press sends one answer and takes the card away; a second press sends nothing', async () => {
    const card = park()
    expect(await answerDeviceConsent(card, 'once')).toBe(true)
    await answerDeviceConsent(card, 'once')
    expect(bridge.grant).toHaveBeenCalledExactlyOnceWith('coder', 's1', 'once')
    expect(respond).toHaveBeenCalledExactlyOnceWith({ grant: 'g1' })
    expect($deviceConsents.get()).toEqual([])
    expect(settled).toHaveBeenCalledOnce()
  })

  it('a refusal asks main for no permit', async () => {
    await answerDeviceConsent(park(), 'deny')
    expect(bridge.grant).not.toHaveBeenCalled()
    expect(respond).toHaveBeenCalledExactlyOnceWith({ denied: true, reason: 'user' })
  })

  it('a chat stopped while main was making the permit never receives it', async () => {
    const card = park()
    bridge.grant.mockImplementation(async () => {
      stopped = true
      return { ok: true, result: { grant: 'g1' } }
    })
    await answerDeviceConsent(card, 'session')
    expect(respond).not.toHaveBeenCalled()
    expect($deviceConsents.get()).toEqual([])
  })

  it('a withdrawn question takes its card away once', () => {
    park()
    expect(clearDeviceConsent('q1')).toBe(true)
    expect(clearDeviceConsent('q1')).toBe(false)
    expect(settled).toHaveBeenCalledOnce()
  })

  it('switching the agent Off denies its open card', async () => {
    park()
    bridge.setMode.mockResolvedValue(state())
    await setUserDeviceMode({ profile: 'coder' }, 'off')
    expect(respond).toHaveBeenCalledExactlyOnceWith({ denied: true, reason: 'off' })
    expect($deviceConsents.get()).toEqual([])
  })
})
