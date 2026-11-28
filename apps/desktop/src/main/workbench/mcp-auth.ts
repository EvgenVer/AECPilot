// Who may talk to the `aec-workbench` MCP server (task T99, decision 0025, C11).
//
// The server listens on 127.0.0.1 only, on a port the OS picks at start-up. That alone
// does not make it ours: any program of the same user, and any web page through DNS
// rebinding, can reach a localhost port. So every request must also carry
// `Authorization: Bearer <token>` with the token made fresh at each start of the
// program — the core gets it in its environment (`AEC_TASKS_TOKEN`) and config.yaml
// holds only `${AEC_TASKS_TOKEN}`. And the `Host` header must name the loopback
// address itself: a page that rebinds its own name to 127.0.0.1 still sends its name.
// Pure functions: the HTTP server in `mcp-server.ts` applies them.

import { randomBytes, timingSafeEqual } from 'node:crypto'

export const TOKEN_ENV = 'AEC_TASKS_TOKEN'

/** 32 random bytes as hex — the token of one run of the program. */
export function newToken(): string {
  return randomBytes(32).toString('hex')
}

/** The bearer token of a request, compared in constant time. */
export function hasToken(header: string | string[] | undefined, token: string): boolean {
  const value = Array.isArray(header) ? header[0] : header
  if (!value || !token) return false
  const match = /^Bearer\s+(\S+)\s*$/i.exec(value)
  if (!match) return false
  const given = Buffer.from(match[1], 'utf8')
  const wanted = Buffer.from(token, 'utf8')
  return given.length === wanted.length && timingSafeEqual(given, wanted)
}

/** `Host` names the loopback address and our port — not a rebound domain. */
export function isLoopbackHost(host: string | undefined, port: number): boolean {
  if (!host) return false
  const allowed = [`127.0.0.1:${port}`, `localhost:${port}`, `[::1]:${port}`]
  return allowed.includes(host.trim().toLowerCase())
}
