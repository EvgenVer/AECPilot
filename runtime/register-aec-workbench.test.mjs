// Task T99: the `aec-workbench` entry — a url with references, in every profile, on a
// temporary home (never the real profile).

import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { mergeMcpServerIntoConfigYaml } from './register-aec-sources.mjs'
import { registerAecWorkbench } from './register-aec-workbench.mjs'

let home

beforeEach(() => {
  home = fs.mkdtempSync(path.join(os.tmpdir(), 'aec-workbench-home-'))
})

afterEach(() => {
  fs.rmSync(home, { recursive: true, force: true })
})

describe('mergeMcpServerIntoConfigYaml with a url (T99)', () => {
  it('writes url, headers and timeout instead of a command', () => {
    const { text } = mergeMcpServerIntoConfigYaml('', 'aec-workbench', {
      url: 'http://127.0.0.1:${AEC_TASKS_PORT}/mcp',
      headers: { Authorization: 'Bearer ${AEC_TASKS_TOKEN}' },
      timeout: 900
    })
    expect(text).toBe(
      [
        'mcp_servers:',
        '  aec-workbench:',
        '    url: "http://127.0.0.1:${AEC_TASKS_PORT}/mcp"',
        '    headers:',
        '      Authorization: "Bearer ${AEC_TASKS_TOKEN}"',
        '    timeout: 900',
        '    enabled: true',
        ''
      ].join('\n')
    )
    expect(text).not.toContain('command:')
  })
})

describe('registerAecWorkbench (T99)', () => {
  it('goes into the main profile and every specialist, holding no token', () => {
    fs.mkdirSync(path.join(home, 'profiles', 'smeta'), { recursive: true })
    fs.writeFileSync(path.join(home, 'config.yaml'), 'model:\n  default: x\n', 'utf-8')

    const first = registerAecWorkbench({ homeDir: home })
    expect(first.changed).toBe(true)
    expect(first.configPaths).toHaveLength(2)
    for (const configPath of first.configPaths) {
      const text = fs.readFileSync(configPath, 'utf-8')
      expect(text).toContain('aec-workbench:')
      expect(text).toContain('${AEC_TASKS_TOKEN}')
      expect(text).not.toMatch(/Bearer [0-9a-f]{16,}/)
    }
    expect(fs.readFileSync(path.join(home, 'config.yaml'), 'utf-8')).toMatch(
      /^model:\n {2}default: x\n/
    )

    // Same port and token references every run: nothing to rewrite, no reload.
    expect(registerAecWorkbench({ homeDir: home }).changed).toBe(false)
    // The «server + laptop» mode turns it off without removing it.
    expect(registerAecWorkbench({ homeDir: home, enabled: false }).changed).toBe(true)
    expect(fs.readFileSync(path.join(home, 'config.yaml'), 'utf-8')).toContain('    enabled: false')
  })
})
