// Full review 2026-12-02 (L31): the installer carries exactly the runtime modules the
// app runs — the main process's imports and theirs — not the development scripts.
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

const { RUNTIME_MODULES } = createRequire(import.meta.url)('../../runtime-modules.cjs') as {
  RUNTIME_MODULES: string[]
}

const RUNTIME = join(__dirname, '../../../../runtime')

/** `runtime/<name>.mjs` the main process loads by path. */
function entryModules(): string[] {
  const source = readFileSync(join(__dirname, 'index.ts'), 'utf8')
  return [
    ...source.matchAll(/join\(__dirname, '\.\.\/\.\.\/\.\.\/\.\.\/runtime\/([\w-]+\.mjs)'\)/g)
  ].map((match) => match[1])
}

/** The relative `.mjs` imports of one runtime module. */
function importsOf(name: string): string[] {
  const source = readFileSync(join(RUNTIME, name), 'utf8')
  return [...source.matchAll(/(?:from|import\()\s*['"]\.\/([\w-]+\.mjs)['"]/g)].map(
    (match) => match[1]
  )
}

describe('runtime modules in the installer', () => {
  it('are the main process entries and everything they import', () => {
    const entries = entryModules()
    expect(entries).toContain('serve.mjs')
    const seen = new Set<string>()
    const todo = [...entries]
    while (todo.length) {
      const name = todo.pop()!
      if (seen.has(name)) continue
      seen.add(name)
      todo.push(...importsOf(name))
    }
    expect([...RUNTIME_MODULES].sort()).toEqual([...seen].sort())
  })

  it('leave the development scripts out', () => {
    for (const tool of [
      'setup.mjs',
      'reset-clean.mjs',
      'stand-provider.mjs',
      'execution-boundary.mjs'
    ]) {
      expect(RUNTIME_MODULES).not.toContain(tool)
    }
  })
})
