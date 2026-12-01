// Task T111 (debt from T109): their remote-setup form asks the bridge which sign-in a server
// address uses before a token is typed (`probeConnectionConfig`). Their Electron asks the
// server; our bridge used to answer with a refusing stand-in, and the form's «Проверить» showed
// «…is not bridged in AECPilot».
//
// Our server signs in only with its token (their OAuth and cloud are PRODUCT HX3), so the
// answer is `token` when the server answers the way ours does: 401 to a request without a
// token, or its status as JSON. Any other answer is a web server of some kind — reachable,
// sign-in unknown. The probe sends no token and asks only `<origin><path>/api/status`.

export interface RemoteServerProbe {
  authMode: 'token' | 'unknown'
  baseUrl: string
  error?: string
  providers: []
  reachable: boolean
  version: null | string
}

export interface ProbeText {
  badAddress: string
  unreachable: (why: string) => string
}

const PROBE_TIMEOUT_MS = 8000

export async function probeRemoteServer(
  remoteUrl: string,
  fetchImpl: typeof fetch,
  text: ProbeText
): Promise<RemoteServerProbe> {
  const typed = remoteUrl.trim()
  let parsed: URL | null = null
  try {
    parsed = /^https?:\/\/[^/\s]+/i.test(typed) ? new URL(typed) : null
  } catch {
    parsed = null
  }
  // Only the server's origin and path: a query or fragment in the typed address must not
  // turn the probe into a request for some other resource.
  const baseUrl = parsed ? `${parsed.origin}${parsed.pathname}`.replace(/\/+$/, '') : typed
  const failed = (error: string): RemoteServerProbe => ({
    authMode: 'unknown',
    baseUrl,
    error,
    providers: [],
    reachable: false,
    version: null
  })

  if (!parsed) return failed(text.badAddress)

  let response: Response
  try {
    response = await fetchImpl(`${baseUrl}/api/status`, {
      signal: AbortSignal.timeout(PROBE_TIMEOUT_MS)
    })
  } catch (error: unknown) {
    return failed(text.unreachable(error instanceof Error ? error.message : String(error)))
  }

  // Ours answers a tokenless `/api/status` with 401, or with its status as JSON. Any other
  // web server (a 404 page, a router's HTML) answered — but its sign-in is unknown.
  if (response.status === 401) {
    await response.body?.cancel().catch(() => undefined)
    return { authMode: 'token', baseUrl, providers: [], reachable: true, version: null }
  }
  const body = response.ok
    ? ((await response.json().catch(() => null)) as { version?: unknown } | null)
    : null
  if (!response.ok) await response.body?.cancel().catch(() => undefined)
  if (body === null || typeof body !== 'object') {
    return { authMode: 'unknown', baseUrl, providers: [], reachable: true, version: null }
  }
  const version = typeof body.version === 'string' ? body.version : null
  return { authMode: 'token', baseUrl, providers: [], reachable: true, version }
}
