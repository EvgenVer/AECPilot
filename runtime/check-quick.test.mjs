import { describe, expect, it } from 'vitest'
import { testsFor, touchesTypes } from './check-quick.mjs'

const APP = 'apps/desktop/src'
const present = (...files) => (file) => files.includes(file)

describe('testsFor', () => {
  it('finds the test beside a changed source file, whatever its extension', () => {
    const files = [`${APP}/main/a.test.ts`, `${APP}/renderer/src/aec/b.test.tsx`, 'runtime/c.test.mjs']
    expect(
      testsFor([`${APP}/main/a.ts`, `${APP}/renderer/src/aec/b.tsx`, 'runtime/c.mjs'], present(...files))
    ).toEqual([...files].sort())
  })

  it('takes a changed test once, and not a deleted one', () => {
    const kept = `${APP}/main/a.test.ts`
    expect(
      testsFor([kept, `${APP}/main/a.ts`, `${APP}/main/gone.test.ts`], present(kept))
    ).toEqual([kept])
  })

  it('leaves the donor zone, end-to-end tests and documents to the full run', () => {
    expect(
      testsFor(
        [`${APP}/renderer/src/donor/x.ts`, 'apps/desktop/e2e/y.ts', 'docs/TASKS.md'],
        () => true
      )
    ).toEqual([])
  })
})

describe('touchesTypes', () => {
  it.each([`${APP}/main/a.ts`, `${APP}/renderer/src/donor/x.tsx`, 'apps/desktop/tsconfig.json', 'pnpm-lock.yaml'])(
    'checks types after a change in %s',
    (file) => expect(touchesTypes(['docs/TASKS.md', file])).toBe(true)
  )

  it('skips them for documents, styles, scripts and Python', () => {
    expect(
      touchesTypes(['docs/TASKS.md', `${APP}/renderer/src/a.css`, 'runtime/c.mjs', 'mcp/x/y.py'])
    ).toBe(false)
  })
})
