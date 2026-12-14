// Tasks T54, T122 — the shipped official plugins go into every profile from their pin.

import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

import { afterEach, describe, expect, it } from 'vitest'

import { OFFICIAL_PLUGINS } from './hermes-env.mjs'
import {
  DELEGATION_PLUGIN_ID,
  installOfficialPlugin,
  installOfficialPlugins,
  isPluginDisabledInConfigYaml,
  officialPluginFiles
} from './register-official-plugins.mjs'
import { mergePluginEnabledIntoConfigYaml } from './register-secret-filter.mjs'

const temps = []
function tempDir() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'aec-official-plugins-'))
  temps.push(dir)
  return dir
}
afterEach(() => {
  while (temps.length) fs.rmSync(temps.pop(), { recursive: true, force: true })
})

function write(dir, rel, text) {
  const file = path.join(dir, ...rel.split('/'))
  fs.mkdirSync(path.dirname(file), { recursive: true })
  fs.writeFileSync(file, text)
}

/** A plugin tree shaped like advanced-delegation 1.2.1 at the pin. */
function fakeDelegation() {
  const dir = tempDir()
  for (const rel of [
    'plugin.yaml',
    '__init__.py',
    'model_map.py',
    'LICENSE',
    'skills/model-routing/SKILL.md',
    'skills/model-routing/scripts/route_ledger.py'
  ])
    write(dir, rel, `${rel} v1\n`)
  write(dir, 'tests/test_x.py', 'import pytest\n')
  write(dir, 'evals/case.json', '{}\n')
  write(dir, 'pytest.ini', '[pytest]\n')
  write(dir, '.gitignore', '*.pyc\n')
  write(dir, 'dashboard/manifest.json', '{}\n')
  write(dir, 'dashboard/dist/index.js', 'window.x = 1\n')
  write(dir, '__pycache__/x.pyc', 'bytes')
  return dir
}

describe('installOfficialPlugin', () => {
  it('copies the plugin tree without tests, evals, caches and the window extension', () => {
    const home = tempDir()
    const source = fakeDelegation()
    expect(installOfficialPlugin(home, DELEGATION_PLUGIN_ID, source)).toEqual({
      changed: true,
      missing: false
    })
    const target = path.join(home, 'plugins', DELEGATION_PLUGIN_ID)
    expect(officialPluginFiles(DELEGATION_PLUGIN_ID, target)).toEqual([
      'LICENSE',
      '__init__.py',
      'model_map.py',
      'plugin.yaml',
      'skills/model-routing/SKILL.md',
      'skills/model-routing/scripts/route_ledger.py'
    ])
    expect(fs.existsSync(path.join(target, 'dashboard'))).toBe(false)
    expect(installOfficialPlugin(home, DELEGATION_PLUGIN_ID, source)).toEqual({
      changed: false,
      missing: false
    })
  })

  it('brings a changed source file across on the next start', () => {
    const home = tempDir()
    const source = fakeDelegation()
    installOfficialPlugin(home, DELEGATION_PLUGIN_ID, source)
    fs.writeFileSync(path.join(source, 'model_map.py'), 'v2\n')
    expect(installOfficialPlugin(home, DELEGATION_PLUGIN_ID, source).changed).toBe(true)
    expect(
      fs.readFileSync(path.join(home, 'plugins', DELEGATION_PLUGIN_ID, 'model_map.py'), 'utf-8')
    ).toBe('v2\n')
  })

  it('removes a file the new pin dropped, keeps the core caches and touches no other plugin', () => {
    const home = tempDir()
    const source = fakeDelegation()
    installOfficialPlugin(home, DELEGATION_PLUGIN_ID, source)
    const target = path.join(home, 'plugins', DELEGATION_PLUGIN_ID)
    write(target, 'slash.py', 'dropped upstream\n')
    write(target, '__pycache__/model_map.cpython-314.pyc', 'bytes')
    write(path.join(home, 'plugins', 'aec-secret-filter'), '__init__.py', 'ours\n')
    expect(installOfficialPlugin(home, DELEGATION_PLUGIN_ID, source).changed).toBe(true)
    expect(fs.existsSync(path.join(target, 'slash.py'))).toBe(false)
    expect(fs.existsSync(path.join(target, '__pycache__', 'model_map.cpython-314.pyc'))).toBe(true)
    expect(
      fs.readFileSync(path.join(home, 'plugins', 'aec-secret-filter', '__init__.py'), 'utf-8')
    ).toBe('ours\n')
  })

  it('leaves the profile alone when setup has not fetched the source', () => {
    const home = tempDir()
    expect(installOfficialPlugin(home, 'google', path.join(home, 'nope'))).toEqual({
      changed: false,
      missing: true
    })
    expect(fs.existsSync(path.join(home, 'plugins'))).toBe(false)
  })
})

describe('installOfficialPlugins', () => {
  it('ships Gemini, Teams meeting summaries and subagent routes (UR48, UR77)', () => {
    expect(OFFICIAL_PLUGINS.map(({ id }) => id).sort()).toEqual([
      'advanced-delegation',
      'google',
      'teams-pipeline'
    ])
  })

  it('installs every plugin it has a source for and names the missing ones', () => {
    const home = tempDir()
    const sources = { google: tempDir() }
    write(sources.google, 'plugin.yaml', 'name: google\nkind: model-provider\n')
    write(sources.google, '__init__.py', '# provider\n')
    const result = installOfficialPlugins(
      home,
      [{ id: 'google' }, { id: 'teams-pipeline' }],
      (id) => sources[id] ?? path.join(home, 'nope', id)
    )
    expect(result).toEqual({ changed: true, missing: ['teams-pipeline'] })
    expect(fs.existsSync(path.join(home, 'plugins', 'google', '__init__.py'))).toBe(true)
  })
})

describe('isPluginDisabledInConfigYaml', () => {
  it('sees the plugin in a block list under plugins.disabled', () => {
    const yaml =
      'plugins:\n  enabled:\n    - aec-secret-filter\n  disabled:\n    - advanced-delegation\n'
    expect(isPluginDisabledInConfigYaml(yaml, DELEGATION_PLUGIN_ID)).toBe(true)
  })

  it('sees it in an inline list', () => {
    expect(
      isPluginDisabledInConfigYaml(
        "plugins:\n  disabled: ['advanced-delegation']\n",
        DELEGATION_PLUGIN_ID
      )
    ).toBe(true)
  })

  it('does not take plugins.enabled or another section for plugins.disabled', () => {
    const yaml =
      'plugins:\n  enabled:\n    - advanced-delegation\n  disabled:\n    - spotify\nother:\n  disabled:\n    - advanced-delegation\n'
    expect(isPluginDisabledInConfigYaml(yaml, DELEGATION_PLUGIN_ID)).toBe(false)
    expect(isPluginDisabledInConfigYaml('', DELEGATION_PLUGIN_ID)).toBe(false)
  })

  it('reads a list written without the extra indent (PyYAML, by hand) — review T54', () => {
    const yaml =
      'plugins:\n  enabled:\n  - aec-secret-filter\n  disabled:\n  - advanced-delegation\n'
    expect(isPluginDisabledInConfigYaml(yaml, DELEGATION_PLUGIN_ID)).toBe(true)
  })
})

describe('plugins.enabled for advanced-delegation', () => {
  it('is added next to the secret filter without dropping it', () => {
    const first = mergePluginEnabledIntoConfigYaml('model: x\n')
    const both = mergePluginEnabledIntoConfigYaml(first.text, DELEGATION_PLUGIN_ID)
    expect(both.text).toBe(
      'model: x\nplugins:\n  enabled:\n    - aec-secret-filter\n    - advanced-delegation\n'
    )
    expect(mergePluginEnabledIntoConfigYaml(both.text, DELEGATION_PLUGIN_ID).changed).toBe(false)
  })

  it('keeps a list without the extra indent valid and does not repeat a present item — review T54', () => {
    const yaml = 'plugins:\n  enabled:\n  - aec-secret-filter\n  disabled:\n  - spotify\n'
    const merged = mergePluginEnabledIntoConfigYaml(yaml, DELEGATION_PLUGIN_ID)
    expect(merged.text).toBe(
      'plugins:\n  enabled:\n  - aec-secret-filter\n  - advanced-delegation\n  disabled:\n  - spotify\n'
    )
    expect(mergePluginEnabledIntoConfigYaml(yaml, 'aec-secret-filter').changed).toBe(false)
  })

  it('fills an empty flow list instead of adding a second `enabled:` — review T54', () => {
    const merged = mergePluginEnabledIntoConfigYaml('plugins:\n  enabled: []\n  disabled: []\n')
    expect(merged.text).toBe('plugins:\n  enabled:\n    - aec-secret-filter\n  disabled: []\n')
  })
})
