/**
 * The environment a command from another machine's agent gets on this computer (task T132).
 *
 * Ported from Hermes Desktop: `deviceExecEnv` of apps/desktop/electron/user-device/ipc.ts and
 * apps/desktop/electron/windows-msys-bash-env.ts at 0d1146454c1f98757ec420f14ab480c29dc8367e
 * (v1.0.3), MIT — Copyright (c) 2025 Nous Research.
 * Edits: our own `AEC_*` and Node's launch settings are withheld too; a key is withheld wherever
 * the word stands in the name, not only at its end; an address with a login in it is withheld.
 */
import { delimiter, dirname } from 'node:path'

/** Nothing that looks like a credential, and nothing of the program's own settings. */
const WITHHELD = [
  /TOKEN/i,
  /SECRET/i,
  /PASSWORD/i,
  /PASSWD/i,
  /CREDENTIAL/i,
  /(^|_)(API)?KEY(_|$)/i,
  /KEYS?$/i,
  /(^|_)(PASS|PAT|PWD|AUTH|DSN)$/i,
  /^HERMES_/i,
  /^AEC_/i,
  /^npm_/i,
  /^pnpm_/i,
  /^NODE_/i,
  /^ELECTRON_/i
]

export function deviceExecEnv(
  base: NodeJS.ProcessEnv,
  cuaDriver: null | string
): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = {}
  for (const [key, value] of Object.entries(base)) {
    if (WITHHELD.some((pattern) => pattern.test(key))) continue
    if (value && /:\/\/[^/\s]*@/.test(value)) continue
    env[key] = value
  }
  // The copy found by `findCuaDriver` goes first, so `cua-driver` in a command means it.
  if (cuaDriver) {
    const pathKey = Object.keys(env).find((key) => key.toUpperCase() === 'PATH') ?? 'PATH'
    env[pathKey] = [dirname(cuaDriver), env[pathKey]].filter(Boolean).join(delimiter)
  }
  // Git Bash rewrites `/FI` and the like into paths; these two switch that off.
  env.MSYS_NO_PATHCONV ??= '1'
  env.MSYS2_ARG_CONV_EXCL ??= '*'
  return env
}
