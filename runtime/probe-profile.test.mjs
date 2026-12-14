// Task T122: a probe's profile copy gets the lazy-install opt-out the app writes at start.
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

import { afterEach, describe, expect, it } from 'vitest'

import { ensureLazyInstallOptOut, prepareProbeProfile } from './probe-profile.mjs'

const made = []
function home(config) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'aec-probe-profile-test-'))
  made.push(dir)
  if (config !== undefined) fs.writeFileSync(path.join(dir, 'config.yaml'), config)
  return dir
}
const read = (dir) => fs.readFileSync(path.join(dir, 'config.yaml'), 'utf-8')

afterEach(() => {
  for (const dir of made.splice(0)) fs.rmSync(dir, { recursive: true, force: true })
})

describe('ensureLazyInstallOptOut', () => {
  it('adds a security section when there is none', () => {
    const dir = home('model:\n  default: x\n')
    expect(ensureLazyInstallOptOut(dir)).toBe(true)
    expect(read(dir)).toBe('model:\n  default: x\nsecurity:\n  allow_lazy_installs: false\n')
  })

  it('puts the key into an existing security section, keeping its other keys', () => {
    const dir = home('security:\n  redact_secrets: true\nmodel: x\n')
    ensureLazyInstallOptOut(dir)
    expect(read(dir)).toBe(
      'security:\n  allow_lazy_installs: false\n  redact_secrets: true\nmodel: x\n'
    )
  })

  it('leaves a value the person set alone', () => {
    const dir = home('security:\n  allow_lazy_installs: true\n')
    expect(ensureLazyInstallOptOut(dir)).toBe(false)
    expect(read(dir)).toBe('security:\n  allow_lazy_installs: true\n')
  })
})

describe('prepareProbeProfile', () => {
  it('refuses the owner’s profiles', () => {
    expect(() => prepareProbeProfile(path.join('D:', 'x', 'runtime', 'dev-profile'))).toThrow(
      /refusing/
    )
  })
})
