import { describe, expect, it } from 'vitest'
import { testsFor } from './check-quick.mjs'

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
