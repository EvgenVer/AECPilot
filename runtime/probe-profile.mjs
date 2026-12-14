// Task T122: a temporary profile copy for a probe, prepared the way the main process prepares
// a profile at start — our plugins in place and the core's lazy installs off.
//
// Why: since core 1.0 a profile without them is "migrated" by the core itself — it fetches the
// `google` and `mem0` plugins from its catalog and installs their Python dependencies before the
// first answer (measured 2026-12-13: 2.5 minutes, network access the product never makes).
// A probe on such a copy measures that migration, not the product.
//
// What the main process does at start, in the same order:
//   1. `installSecretFilter` — our filter plugin, the Mem0 plugin at its pin and the official
//      plugins of the delivery (`register-secret-filter.mjs`);
//   2. `security.allow_lazy_installs: false` when the key is absent
//      (`agent-defaults-pure.ts::CORE_OPT_OUTS`, `index.ts::applyCoreOptOuts`).
//
// The shipped-skills marker the filter writes follows `AEC_SKILLS_DIR` as read when
// `register-aec-rag.mjs` loads: set it before importing this module.
//
// Only for temporary copies: never call it on `runtime/dev-profile` or the owner's profile.

import fs from 'node:fs'
import path from 'node:path'

import { installSecretFilter } from './register-secret-filter.mjs'

/** Adds `security.allow_lazy_installs: false` to `config.yaml` unless the key is there. */
export function ensureLazyInstallOptOut(home) {
  const configPath = path.join(home, 'config.yaml')
  const config = fs.existsSync(configPath) ? fs.readFileSync(configPath, 'utf-8') : ''
  if (/^\s+allow_lazy_installs:/m.test(config)) return false
  if (/^security:[ \t]*$/m.test(config)) {
    fs.writeFileSync(
      configPath,
      config.replace(/^security:[ \t]*$/m, 'security:\n  allow_lazy_installs: false')
    )
    return true
  }
  const separator = config === '' || config.endsWith('\n') ? '' : '\n'
  fs.writeFileSync(configPath, `${config}${separator}security:\n  allow_lazy_installs: false\n`)
  return true
}

/** Prepares a temporary profile copy as the main process prepares a profile at start. */
export function prepareProbeProfile(home) {
  const resolved = path.resolve(home)
  if (/[\\/](dev-profile|@aecpilot)([\\/]|$)/i.test(resolved)) {
    throw new Error(`refusing to prepare a non-temporary profile: ${resolved}`)
  }
  fs.mkdirSync(resolved, { recursive: true })
  installSecretFilter(resolved)
  ensureLazyInstallOptOut(resolved)
}
