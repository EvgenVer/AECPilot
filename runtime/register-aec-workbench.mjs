// Registers the `aec-workbench` MCP server — the agent's tools for the project's
// tasks (task T99, decision 0025).
//
// Unlike our other servers it is not a program the core starts: the server lives in
// the app's main process and listens on 127.0.0.1 (apps/desktop/src/main/workbench/
// mcp-server.ts). So the entry is a `url` with an `Authorization` header, and both
// carry only references — `${AEC_TASKS_PORT}` and `${AEC_TASKS_TOKEN}`. The app makes
// a new port and token at each start and hands them to the gateway in its
// environment; our secret source (plugins/aec_secret_filter/key_source.py) passes
// them into every profile's secrets, which is where the core renders `${VAR}` from
// while it multiplexes profiles. The file itself never changes between runs.
//
// Like `aec-roster` it goes into every profile, each named by its own config path:
// a specialist the person talks to manages the same project's tasks.
//
// Usage:
//   node runtime/register-aec-workbench.mjs

import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { HERMES_HOME_DIR } from './hermes-env.mjs'
import { mergeMcpServerIntoConfigYaml } from './register-aec-sources.mjs'
import { profileConfigPaths } from './register-aec-roster.mjs'

export const WORKBENCH_SERVER = 'aec-workbench'
export const WORKBENCH_URL = 'http://127.0.0.1:${AEC_TASKS_PORT}/mcp'
export const WORKBENCH_HEADERS = { Authorization: 'Bearer ${AEC_TASKS_TOKEN}' }
/** A delete or a bulk change waits for the person's answer in a dialog: the
 *  tool call must outlive a person reading it (the core's default is 300 s). */
export const WORKBENCH_TIMEOUT_S = 900

/** Writes `mcp_servers.aec-workbench` into every profile. `enabled: false` (the
 *  «server + laptop» mode, UR63) keeps the entry but the core does not connect. */
export function registerAecWorkbench({ homeDir = HERMES_HOME_DIR, enabled = true } = {}) {
  const configPaths = profileConfigPaths(homeDir)
  let changed = false
  for (const configPath of configPaths) {
    const existing = fs.existsSync(configPath) ? fs.readFileSync(configPath, 'utf-8') : ''
    const merged = mergeMcpServerIntoConfigYaml(existing, WORKBENCH_SERVER, {
      url: WORKBENCH_URL,
      headers: WORKBENCH_HEADERS,
      timeout: WORKBENCH_TIMEOUT_S,
      enabled
    })
    if (!merged.changed) continue
    fs.mkdirSync(path.dirname(configPath), { recursive: true })
    fs.writeFileSync(configPath, merged.text, 'utf-8')
    changed = true
  }
  return { changed, configPaths }
}

const isMain = process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])

if (isMain) {
  const result = registerAecWorkbench()
  console.log(`== aec-workbench registered (changed=${result.changed})`)
  for (const configPath of result.configPaths) console.log(`   ${configPath}`)
}
