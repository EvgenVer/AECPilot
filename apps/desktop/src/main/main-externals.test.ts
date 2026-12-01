// Task T64: the built main process asks only for the packages the packed app carries
// (main-externals.cjs). On the 0.2.0 zip `yaml` and `@modelcontextprotocol/sdk` stayed
// external and the installed app died at start.
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'

const { MAIN_RUNTIME_PACKAGES, bareModules, missingMainPackages } = createRequire(import.meta.url)(
  '../../main-externals.cjs'
) as {
  MAIN_RUNTIME_PACKAGES: string[]
  bareModules: (source: string) => string[]
  missingMainPackages: (outMainDir: string, allowed?: string[]) => string[]
}

describe('bareModules', () => {
  it('names packages, not built-ins, electron or relative chunks', () => {
    const source = [
      'const fs = require("node:fs");',
      'const url = require("url");',
      'const electron = require("electron");',
      'const plan = require("./plan-pure-KQ0qpvfl.js");',
      'const yaml = require("yaml");',
      'const sdk = require("@modelcontextprotocol/sdk/server/index.js");',
      'const types = require("@modelcontextprotocol/sdk/types.js");',
      'const sheet = await import("exceljs");',
      // Bundled ajv's generated code — text, not calls.
      'uri$1.code = \'require("ajv/dist/runtime/uri").default\';',
      'code: (0, codegen_1._)`require(\\"ajv/dist/runtime/validation_error\\").default`'
    ].join('\n')
    expect(bareModules(source)).toEqual(['@modelcontextprotocol/sdk', 'exceljs', 'yaml'])
  })
})

describe('missingMainPackages', () => {
  let dir = ''
  afterEach(() => {
    if (dir) rmSync(dir, { recursive: true, force: true })
    dir = ''
  })

  function outMain(files: Record<string, string>): string {
    dir = mkdtempSync(join(tmpdir(), 'aecpilot-main-externals-'))
    const out = join(dir, 'out', 'main')
    mkdirSync(out, { recursive: true })
    for (const [name, body] of Object.entries(files)) writeFileSync(join(out, name), body)
    return out
  }

  it('reports the 0.2.0 defect: yaml and the MCP SDK outside the packed list', () => {
    const out = outMain({
      'index.js':
        'require("yaml"); require("@modelcontextprotocol/sdk/types.js"); import("get-windows")',
      'sheet-read-1.js': 'import("exceljs")'
    })
    expect(missingMainPackages(out)).toEqual(['@modelcontextprotocol/sdk', 'yaml'])
  })

  it('passes a main process that asks only for the packed packages', () => {
    const out = outMain({
      'index.js': 'require("node:fs"); import("exceljs"); import("get-windows")'
    })
    expect(missingMainPackages(out)).toEqual([])
    expect(MAIN_RUNTIME_PACKAGES).toEqual(['exceljs', 'get-windows'])
  })
})
