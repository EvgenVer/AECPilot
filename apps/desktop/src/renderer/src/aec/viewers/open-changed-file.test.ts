import { beforeEach, describe, expect, it, vi } from 'vitest'

const calls = vi.hoisted(() => ({ git: true, local: vi.fn(), review: vi.fn() }))
vi.mock('../../donor/store/coding-status', () => ({ isGitRepoPath: async () => calls.git }))
vi.mock('../../donor/store/review', () => ({ openReviewForPath: calls.review }))
vi.mock('./open-local-file', () => ({ openLocalFile: calls.local }))

import { openChangedFile } from './open-changed-file'

const open = (name: string): Promise<void> =>
  openChangedFile({ path: name, diskPath: name }, 'D:\\Проект 1', null, 'main')

describe('a row of the changed-files table (T159)', () => {
  beforeEach(() => {
    calls.git = true
    calls.local.mockClear()
    calls.review.mockClear()
  })

  it('opens a document itself, under git or not', async () => {
    await open('Отчёты и письма/Записка.docx')
    expect(calls.local).toHaveBeenCalledWith('D:\\Проект 1\\Отчёты и письма\\Записка.docx')
    expect(calls.review).not.toHaveBeenCalled()
  })

  it('opens the comparison of a text under git, and the text itself without git', async () => {
    await open('src/calc.py')
    expect(calls.review).toHaveBeenCalledWith('src/calc.py', null, 'main')
    calls.git = false
    await open('src/calc.py')
    expect(calls.local).toHaveBeenCalledWith('D:\\Проект 1\\src\\calc.py')
  })
})
