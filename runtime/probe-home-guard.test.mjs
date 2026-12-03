// Review of stage 5 (2026-12-02): a probe started without AEC_HERMES_HOME used to fall
// back to runtime/dev-profile — the owner's manual-acceptance profile (AGENTS.md,
// «Owner's data») — and created specialists and logs there. The guard lives where every
// probe gets its profile, so a new probe cannot forget it.
import path from 'node:path'

import { describe, expect, it } from 'vitest'

import { probeHomeRefusal } from './hermes-env.mjs'

const OWNER = path.resolve('D:/my program/AECPilot/runtime/dev-profile')

describe('probeHomeRefusal', () => {
  it('refuses a probe on the owner profile, whatever the letter case', () => {
    expect(probeHomeRefusal('C:/x/runtime/group-owner-probe.mjs', OWNER, OWNER)).toMatch(
      /AEC_HERMES_HOME/
    )
    expect(
      probeHomeRefusal('C:/x/runtime/kanban-probe.mjs', OWNER.toUpperCase(), OWNER)
    ).toMatch(/AEC_HERMES_HOME/)
  })

  it('lets a probe run on a temporary copy', () => {
    const copy = path.resolve('C:/Temp/aec-e2e-copy')
    expect(probeHomeRefusal('C:/x/runtime/kanban-probe.mjs', copy, OWNER)).toBeNull()
  })

  it('never stops the app or the other scripts', () => {
    expect(probeHomeRefusal('C:/x/out/main/index.js', OWNER, OWNER)).toBeNull()
    expect(probeHomeRefusal('C:/x/runtime/setup.mjs', OWNER, OWNER)).toBeNull()
    expect(probeHomeRefusal(undefined, OWNER, OWNER)).toBeNull()
  })

  // Full review 2026-12-02 (M20): scripts in runtime/ without the -probe suffix.
  const RUNTIME = path.dirname(OWNER)
  it('refuses every other runtime entry point on the owner profile', () => {
    for (const name of [
      'soul-check.mjs',
      'aec-sources-check.mjs',
      'gateway-smoke.mjs',
      'tool-registry.mjs',
      'platform-registry.mjs',
      'stand-provider.mjs'
    ]) {
      expect(probeHomeRefusal(path.join(RUNTIME, name), OWNER, OWNER), name).toMatch(
        /AEC_HERMES_HOME/
      )
    }
  })

  it('lets setup, reset and the scripts that never touch the profile run', () => {
    for (const name of ['setup.mjs', 'reset-clean.mjs', 'parity-registry.mjs', 'vendor-donor.mjs', 'donor-env.mjs']) {
      expect(probeHomeRefusal(path.join(RUNTIME, name), OWNER, OWNER), name).toBeNull()
    }
    expect(
      probeHomeRefusal(path.join(RUNTIME, 'soul-check.mjs'), path.resolve('C:/Temp/copy'), OWNER)
    ).toBeNull()
  })
})
