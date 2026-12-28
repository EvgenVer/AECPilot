/**
 * «Работа агента на этом компьютере» in the window (task T132, UR73; decision 0031, T147).
 *
 * Ported from Hermes Desktop v1.0.3 (`store/user-device.ts`, MIT). Hermes 1.1 replaced the three
 * modes with one On/Off switch that is asked once; ours stay (Off by default, ask every time,
 * always), so this file and its three neighbours are our own surface and no longer live in the
 * donor zone.
 *
 * Main is the authority (`main/user-device/`): it keeps the modes, mints every grant, declares this
 * computer to the core and answers `exec`, `cancel` and `release` itself. The window shows the
 * setting and the card, and hands the person's answer back.
 */
import { atom } from 'nanostores'

import {
  agentUserDeviceMode,
  type DeviceAuthorizeResult,
  type DeviceGrantScope,
  type UserDeviceAgent,
  type UserDeviceMode,
  type UserDeviceState
} from '../../../../shared/user-device'
import { $deviceConsents, type DeviceConsentRequest } from '../../donor/store/device-consents'
import { respondToServerRequest } from '../../donor/store/server-requests'

export const $userDevice = atom<UserDeviceState | null>(null)

/** Absent in tests that build no preload. */
export function userDeviceBridge(): Window['aecpilot']['userDevice'] | undefined {
  return typeof window === 'undefined' ? undefined : window.aecpilot?.userDevice
}

let loading: null | Promise<unknown> = null

function adopt(state: UserDeviceState): void {
  $userDevice.set(state)
  denyConsents((card) => agentUserDeviceMode(state, card.agent) === 'off', 'off')
}

/** The setting, read once from main and then kept current by its change broadcast. */
export async function loadUserDevice(): Promise<null | UserDeviceState> {
  const bridge = userDeviceBridge()
  if (!bridge) return null
  if (!loading) {
    const unsubscribe = bridge.onChanged(adopt)
    const before = $userDevice.get()
    loading = bridge.state().then(
      (state) => {
        // A broadcast that arrived meanwhile is newer than this answer.
        if ($userDevice.get() === before) adopt(state)
      },
      () => {
        unsubscribe()
        loading = null
      }
    )
  }
  await loading
  return $userDevice.get()
}

/** The agent was deleted, or renamed to *renamedTo* and its setting follows it. */
export async function forgetUserDeviceAgent(
  agent: UserDeviceAgent,
  renamedTo?: string
): Promise<void> {
  const bridge = userDeviceBridge()
  if (bridge) adopt(await bridge.forgetAgent(agent.profile || 'default', renamedTo))
}

export async function setUserDeviceMode(
  agent: UserDeviceAgent,
  mode: UserDeviceMode
): Promise<void> {
  const bridge = userDeviceBridge()
  if (!bridge) return
  await loadUserDevice()
  adopt(await bridge.setMode(agent.profile || 'default', mode))
}

/** Main holds the connection and declares this computer on it: the window never does. */
export const deviceDeclaration = (_connectionId: null | string): null => null
export const registerDeviceDeclarer = (_declarer: unknown): void => {}

export function isThisDevice(deviceId: unknown): boolean {
  return $userDevice.get()?.descriptor.device_id === deviceId
}

// The consent cards. The list is the donor's (`store/device-consents.ts`): the chat's «waits for
// you» mark reads it, and a stopped chat drops its cards from it.

export type DeviceConsentChoice = 'deny' | DeviceGrantScope

export function parkDeviceConsent(card: DeviceConsentRequest): void {
  $deviceConsents.set([
    ...$deviceConsents.get().filter((item) => item.requestId !== card.requestId),
    card
  ])
}

/** Drops a card whose request is answered or withdrawn. True when there was one. */
export function clearDeviceConsent(requestId: string): boolean {
  const current = $deviceConsents.get()
  const card = current.find((item) => item.requestId === requestId)
  if (!card) return false
  $deviceConsents.set(current.filter((item) => item !== card))
  card.settled()
  return true
}

function denyConsents(match: (card: DeviceConsentRequest) => boolean, reason: string): void {
  for (const card of $deviceConsents.get().filter(match)) {
    respondToServerRequest(card.requestId, { denied: true, reason })
    clearDeviceConsent(card.requestId)
  }
}

/** Answers a card: refuse, or have main mint a grant and hand it to the agent. False when nothing
 * was sent. A chat stopped, or a request withdrawn, meanwhile never receives the grant: main forgets
 * the unused one by its own deadline. */
export async function answerDeviceConsent(
  card: DeviceConsentRequest,
  choice: DeviceConsentChoice
): Promise<boolean> {
  const bridge = userDeviceBridge()
  let result: DeviceAuthorizeResult = { denied: true, reason: 'user' }

  if (card.gone()) {
    clearDeviceConsent(card.requestId)
    return true
  }
  if (choice !== 'deny' && bridge) {
    const answer = await bridge.grant(card.agent.profile ?? null, card.sessionId, choice)
    if (card.gone()) {
      clearDeviceConsent(card.requestId)
      return true
    }
    result = answer.ok ? answer.result : { denied: true, reason: answer.message }
  }

  const sent = respondToServerRequest(card.requestId, { ...result })
  if (sent) clearDeviceConsent(card.requestId)
  return sent
}
