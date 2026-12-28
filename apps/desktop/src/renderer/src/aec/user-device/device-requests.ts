/**
 * The `device.authorize` request: parks the card that asks the person (task T132, UR73). Ours, ported from Hermes Desktop v1.0.3
 * (`app/session/hooks/use-message-stream/gateway-event/device-requests.ts`, MIT); why it left the donor zone — `./store.ts`.
 */
import {
  DEVICE_NOT_THIS,
  DEVICE_REFUSED,
  type DeviceAuthorizeParams,
  type UserDeviceAgent,
  type UserDeviceAnswer
} from '../../../../shared/user-device'
import {
  declineIfSessionStopped,
  type Handler,
  markNeedsInput,
  str
} from '../../donor/app/session/hooks/use-message-stream/gateway-event/server-request-context'
import type { ScopedServerRequest } from '../../donor/store/gateway'
import {
  forgetServerRequest,
  hasOpenServerRequest,
  rememberServerRequest
} from '../../donor/store/server-requests'
import { isThisDevice, loadUserDevice, parkDeviceConsent, userDeviceBridge } from './store'

/**
 * Main answers `device.exec`, `device.cancel` and `device.release` itself; the only request that
 * reaches a window is a question for the person. A request naming another device id is declined
 * (4404): it was meant for the window of another computer.
 */

type Bridge = NonNullable<ReturnType<typeof userDeviceBridge>>

function relay<T extends object>(request: ScopedServerRequest, answer: UserDeviceAnswer<T>) {
  if (answer.ok) {
    request.respond(Object.fromEntries(Object.entries(answer.result)))
  } else {
    request.fail(answer.code, answer.message)
  }
}

/** The bridge when this request is for this computer; otherwise the request is answered with the refusal. */
async function bridgeFor(request: ScopedServerRequest): Promise<Bridge | null> {
  const bridge = userDeviceBridge()

  if (!bridge) {
    request.fail(
      DEVICE_REFUSED,
      'Execution on this computer is only available in the AECPilot app.'
    )

    return null
  }

  await loadUserDevice()

  if (!isThisDevice(request.params.device_id)) {
    request.fail(DEVICE_NOT_THIS, 'This window is a different device.')

    return null
  }

  return bridge
}

/** The profile the core named in the request, never the one of the chat on screen: a background
 * agent's request would borrow its setting. No name at all is `null`, which is Off. */
const agentOf = (request: ScopedServerRequest): UserDeviceAgent => ({
  connectionId: request.connectionId,
  profile: typeof request.params.profile === 'string' ? request.params.profile : null
})

const deviceAuthorize: Handler = (ctx) => {
  const { request } = ctx

  if (declineIfSessionStopped(ctx)) {
    return
  }

  // Open before the bridge round trips, so a `request.cancel` during them forgets it.
  rememberServerRequest(request)

  // Withdrawn (`request.cancel`, already forgotten) or the chat was stopped meanwhile: no card.
  const gone = () => {
    if (!hasOpenServerRequest(request.id)) {
      return true
    }

    if (declineIfSessionStopped(ctx)) {
      forgetServerRequest(request.id)

      return true
    }

    return false
  }

  void bridgeFor(request).then(async (bridge) => {
    if (!bridge) {
      forgetServerRequest(request.id)

      return
    }

    if (gone()) {
      return
    }

    const params = request.params as unknown as DeviceAuthorizeParams
    const answer = await bridge.authorize(params)

    if (gone()) {
      return
    }

    if (!answer.ok || !('ask' in answer.result)) {
      forgetServerRequest(request.id)
      relay(request, answer)

      return
    }

    parkDeviceConsent({
      agent: agentOf(request),
      gone,
      params,
      requestId: request.id,
      sessionId: ctx.sessionId,
      settled: () => {
        if (ctx.sessionId) {
          ctx.deps.updateSessionState(ctx.sessionId, (session) => ({
            ...session,
            needsInput: false
          }))
        }
      },
      summary: str(request.params.summary)
    })
    markNeedsInput(ctx)
  })
}

export const DEVICE_REQUEST_HANDLERS: Record<string, Handler> = {
  'device.authorize': deviceAuthorize
}
