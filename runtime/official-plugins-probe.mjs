// Task T122 (UR77): the official plugins the delivery ships work on the pinned core without
// the network.
//
// On a temporary profile copy (AEC_HERMES_HOME, never the owner's profile — hermes-env.mjs
// refuses it) this installs the plugins the way the main process does at start
// (`probe-profile.mjs::prepareProbeProfile`), then asks the core itself, with no network:
//   1. provider discovery registers Gemini (`gemini`, `google-ai-ultra`) from the profile copy;
//   2. the default-plugin installer counts `google` as present (`_settled`) and is not allowed
//      to fetch (`fetch_policy` = "denied" — `security.allow_lazy_installs: false`);
//   3. the plugin manager sees `advanced-delegation` enabled and `teams-pipeline` present but
//      off, as in Hermes.
// Network access is cut inside the child (socket.connect raises), so a hidden download fails
// loudly instead of passing.
//
// Usage: AEC_HERMES_HOME=<temporary copy of runtime/e2e-profile> node runtime/official-plugins-probe.mjs
// Exit code: 0 = every check passed.

import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'

import { HERMES_HOME_DIR, PYTHON_ARGS, PYTHON_BIN } from './hermes-env.mjs'
import { prepareProbeProfile } from './probe-profile.mjs'

const home = HERMES_HOME_DIR
// Our plugins and the lazy-install opt-out, as the main process sets them up at start.
prepareProbeProfile(home)

const script = String.raw`
import json, os, socket, sys
from pathlib import Path

def _no_network(*a, **k):
    raise OSError("network is cut in this probe")
socket.socket.connect = _no_network
socket.create_connection = _no_network

home = Path(os.environ["HERMES_HOME"])
out = {}

from providers import get_provider_profile
out["gemini"] = get_provider_profile("gemini") is not None
out["google_ai_ultra"] = get_provider_profile("google-ai-ultra") is not None

from hermes_cli.plugin_catalog import get_catalog_entry
from hermes_cli import default_plugins
entry = get_catalog_entry("google")
out["catalog_google_default"] = bool(entry and entry.default)
out["google_settled"] = bool(entry) and default_plugins._settled(home, entry)
out["fetch_policy"] = default_plugins.fetch_policy(home)

from hermes_cli.plugins import discover_plugins, get_plugin_manager
discover_plugins()
manager = get_plugin_manager()
plugins = {}
for key, loaded in getattr(manager, "_plugins", {}).items():
    plugins[str(key)] = bool(getattr(loaded, "enabled", False))
out["plugins"] = plugins
print(json.dumps(out))
`

const run = spawnSync(PYTHON_BIN, [...PYTHON_ARGS, '-c', script], {
  env: { ...process.env, HERMES_HOME: home, PYTHONIOENCODING: 'utf-8' },
  encoding: 'utf-8',
  timeout: 300_000
})
if (run.status !== 0) {
  console.error(run.stderr.slice(-3000))
  process.exit(2)
}
const line = run.stdout.trim().split(/\r?\n/).pop()
const got = JSON.parse(line)
console.log(JSON.stringify(got, null, 2))

const delegation = Object.entries(got.plugins).find(([k]) => k.includes('advanced-delegation'))
const teams = Object.entries(got.plugins).find(([k]) => k.includes('teams-pipeline'))
const checks = [
  ['Gemini provider registered from the profile copy', got.gemini && got.google_ai_ultra],
  ['their catalog makes google a default', got.catalog_google_default],
  ['the default-plugin installer counts google as present', got.google_settled],
  ['the core may not fetch plugins', got.fetch_policy === 'denied'],
  ['advanced-delegation loaded and enabled', Boolean(delegation && delegation[1])],
  ['teams-pipeline present and off', Boolean(teams) && !teams[1]],
  [
    'plugins live in the profile',
    fs.existsSync(path.join(home, 'plugins', 'google', 'plugin.yaml'))
  ]
]
let failed = 0
for (const [what, ok] of checks) {
  console.log(`${ok ? 'PASS' : 'FAIL'} ${what}`)
  if (!ok) failed++
}
process.exit(failed ? 1 : 0)
