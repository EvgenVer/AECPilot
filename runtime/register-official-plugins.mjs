// Official Hermes plugins the delivery ships (tasks T54, T122; UR48, UR77), copied into the
// profile from their pin.
//
// WHY A COPY FROM THE PIN, NOT THEIR CATALOG INSTALL. Their window offers to install these
// from GitHub, and the core 1.0 installs catalog defaults (`google`) by itself on start. The
// product ships them instead (in the delivery, pinned by commit, never fetched from the
// network): setup fetches the commit their own catalog reviewed
// (`hermes-env.mjs::OFFICIAL_PLUGINS_SHA`) and this module puts each one where the core looks
// for user plugins: `$HERMES_HOME/plugins/<name>/`. The core's default-plugin installer then
// counts a tree of that name as the person's and never fetches it
// (`hermes_cli/default_plugins.py::_settled`); `security.allow_lazy_installs: false` in the
// profile keeps it from fetching anything else.
//
// WHICH ARE SWITCHED ON. A `kind: model-provider` plugin (`google`) is imported by provider
// discovery from the flat plugins folder whatever `plugins.enabled` says
// (`providers/__init__.py::_scan_home_layer`). A standalone plugin stays off until named in
// `plugins.enabled`: the caller names `advanced-delegation` (UR48), and `teams-pipeline` stays
// off as in Hermes, where it is not a catalog default — the person switches it on with the
// Teams setup. A plugin the person switched off (`plugins.disabled`) stays off.
//
// What is not copied: their tests and evals (they import pytest, which the core venv does not
// have) and `advanced-delegation/dashboard` — a web-dashboard extension, a plugin that changes
// the window (HX5).

import fs from 'node:fs'
import path from 'node:path'

import { OFFICIAL_PLUGINS, officialPluginDir } from './hermes-env.mjs'

/** Folder name in the profile = `name` in the plugin's manifest. */
export const DELEGATION_PLUGIN_ID = 'advanced-delegation'

/** Names never copied, at any depth of a plugin tree. */
const SKIPPED_NAMES = new Set(['tests', 'evals', '__pycache__', '.gitignore', 'pytest.ini', '.pytest_cache'])

/** Paths inside a plugin tree never copied (POSIX, relative to the plugin folder). */
const SKIPPED_PATHS = new Set(['advanced-delegation/dashboard'])

/** Relative POSIX paths of the files that make up `id` at the pin, in a stable order. */
export function officialPluginFiles(id, sourceDir = officialPluginDir(id)) {
  const files = []
  const walk = (dir, rel) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const childRel = rel ? `${rel}/${entry.name}` : entry.name
      if (SKIPPED_NAMES.has(entry.name) || SKIPPED_PATHS.has(`${id}/${childRel}`)) continue
      if (entry.isDirectory()) walk(path.join(dir, entry.name), childRel)
      else if (entry.isFile()) files.push(childRel)
    }
  }
  walk(sourceDir, '')
  return files.sort()
}

/** Files under `dir` (relative POSIX), skipping the caches the core writes there. */
function existingFiles(dir) {
  const files = []
  const walk = (current, rel) => {
    let entries = []
    try {
      entries = fs.readdirSync(current, { withFileTypes: true })
    } catch {
      return
    }
    for (const entry of entries) {
      if (entry.name === '__pycache__') continue
      const childRel = rel ? `${rel}/${entry.name}` : entry.name
      if (entry.isDirectory()) walk(path.join(current, entry.name), childRel)
      else files.push(childRel)
    }
  }
  walk(dir, '')
  return files
}

/**
 * Mirrors one plugin into `<home>/plugins/<id>`: copies what changed and removes what the pin
 * no longer has (the folder is ours, the person does not edit it). Idempotent;
 * `{ changed, missing }`. `missing: true` — no source (setup not run): the profile is left
 * alone and the caller decides what to say.
 */
export function installOfficialPlugin(hermesHomeDir, id, sourceDir = officialPluginDir(id)) {
  if (!fs.existsSync(path.join(sourceDir, 'plugin.yaml'))) return { changed: false, missing: true }

  const target = path.join(hermesHomeDir, 'plugins', id)
  const wanted = officialPluginFiles(id, sourceDir)
  let changed = false
  for (const rel of wanted) {
    const source = fs.readFileSync(path.join(sourceDir, ...rel.split('/')))
    const destination = path.join(target, ...rel.split('/'))
    let existing = null
    try {
      existing = fs.readFileSync(destination)
    } catch {
      // not there yet
    }
    if (existing === null || !existing.equals(source)) {
      fs.mkdirSync(path.dirname(destination), { recursive: true })
      fs.writeFileSync(destination, source)
      changed = true
    }
  }
  const keep = new Set(wanted)
  for (const rel of existingFiles(target)) {
    if (keep.has(rel)) continue
    fs.rmSync(path.join(target, ...rel.split('/')), { force: true })
    changed = true
  }
  return { changed, missing: false }
}

/** Every shipped plugin into one profile; `{ changed, missing: [ids] }`. */
export function installOfficialPlugins(hermesHomeDir, plugins = OFFICIAL_PLUGINS, dirOf = officialPluginDir) {
  let changed = false
  const missing = []
  for (const { id } of plugins) {
    const result = installOfficialPlugin(hermesHomeDir, id, dirOf(id))
    if (result.missing) missing.push(id)
    else if (result.changed) changed = true
  }
  return { changed, missing }
}

/** True when `plugins.disabled` in this `config.yaml` text names `pluginId`: the
 *  person switched it off, and starting the app must not switch it back on. */
export function isPluginDisabledInConfigYaml(yamlText, pluginId) {
  const lines = yamlText.split(/\r?\n/)
  const start = lines.findIndex((line) => /^plugins:\s*(#.*)?$/.test(line))
  if (start === -1) return false
  let inDisabled = false
  for (let i = start + 1; i < lines.length; i++) {
    const line = lines[i]
    if (/^\S/.test(line)) break
    // A key of `plugins:`; a list item may sit at the same indent (`  - x`, PyYAML).
    if (/^ {2}[^\s-]/.test(line)) {
      const inline = line.match(/^ {2}disabled:\s*\[(.*)\]\s*(#.*)?$/)
      if (inline) {
        return inline[1]
          .split(',')
          .map((item) => item.trim().replace(/^['"]|['"]$/g, ''))
          .includes(pluginId)
      }
      inDisabled = /^ {2}disabled:\s*(#.*)?$/.test(line)
      continue
    }
    if (inDisabled) {
      const item = line
        .trim()
        .replace(/^-\s*/, '')
        .replace(/^['"]|['"]$/g, '')
      if (item === pluginId) return true
    }
  }
  return false
}
