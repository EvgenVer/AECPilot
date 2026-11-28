// The gate of the `aec-workbench` server (task T99): token and loopback host.

import { describe, expect, it } from 'vitest'

import { hasToken, isLoopbackHost, newToken } from './mcp-auth'

describe('aec-workbench gate', () => {
  it('lets in only the bearer token of this run', () => {
    const token = newToken()
    expect(token).toMatch(/^[0-9a-f]{64}$/)
    expect(newToken()).not.toBe(token)
    expect(hasToken(`Bearer ${token}`, token)).toBe(true)
    expect(hasToken(`bearer ${token}`, token)).toBe(true)
    expect(hasToken(undefined, token)).toBe(false)
    expect(hasToken('', token)).toBe(false)
    expect(hasToken(token, token)).toBe(false)
    expect(hasToken(`Bearer ${token.slice(1)}`, token)).toBe(false)
    expect(hasToken(`Bearer ${token}x`, token)).toBe(false)
    expect(hasToken('Bearer ', '')).toBe(false)
  })

  it('takes only the loopback address as the host', () => {
    expect(isLoopbackHost('127.0.0.1:5123', 5123)).toBe(true)
    expect(isLoopbackHost('localhost:5123', 5123)).toBe(true)
    expect(isLoopbackHost('evil.example:5123', 5123)).toBe(false)
    expect(isLoopbackHost('127.0.0.1:80', 5123)).toBe(false)
    expect(isLoopbackHost(undefined, 5123)).toBe(false)
  })
})
