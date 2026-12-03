// Full review 2026-12-02 (M22): a packed app without the core manifest or the MCP
// interpreter stops the installer build. Review of that fix: the check had no test.
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { afterEach, describe, expect, it } from 'vitest'

const require = createRequire(import.meta.url)
const { absentLandmarks, PAYLOAD_LANDMARKS } = require('../../payload-landmarks.cjs') as {
  absentLandmarks: (dir: string) => string[]
  PAYLOAD_LANDMARKS: string[]
}

let dir = ''

afterEach(() => {
  if (dir) rmSync(dir, { force: true, recursive: true })
})

describe('installer payload landmarks', () => {
  it('names what a half-staged app lacks', () => {
    dir = mkdtempSync(join(tmpdir(), 'aec-landmarks-'))
    expect(absentLandmarks(dir)).toEqual(PAYLOAD_LANDMARKS)

    mkdirSync(join(dir, 'runtime', 'core'), { recursive: true })
    writeFileSync(join(dir, 'runtime', 'core', 'manifest.json'), '{}')
    expect(absentLandmarks(dir)).toEqual(['runtime/mcp/python/python.exe'])

    mkdirSync(join(dir, 'runtime', 'mcp', 'python'), { recursive: true })
    writeFileSync(join(dir, 'runtime', 'mcp', 'python', 'python.exe'), '')
    expect(absentLandmarks(dir)).toEqual([])
  })
})
