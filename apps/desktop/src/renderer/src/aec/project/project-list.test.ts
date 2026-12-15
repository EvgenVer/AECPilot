// Задача T125 (UR68): строка списка проектов действует на НАШ проект.

import { beforeEach, describe, expect, it, vi } from 'vitest'

const { notify, requestFreshSession } = vi.hoisted(() => ({
  notify: vi.fn(),
  requestFreshSession: vi.fn()
}))
vi.mock('../../donor/store/notifications', () => ({ notify }))
vi.mock('../../donor/store/profile', () => ({ requestFreshSession }))

import {
  forgetProjectRow,
  isOpenProjectRow,
  openProjectFolder,
  openProjectRow,
  projectRowExpanded,
  provideProjectActions,
  renameProjectRow
} from './project-list'

const open = { name: 'Мост', vaultPath: 'D:\\Мост' }
const row = { folders: ['D:/Тоннель'], path: 'D:/Тоннель' }

beforeEach(() => {
  notify.mockReset()
  requestFreshSession.mockReset()
})

describe('строка проекта', () => {
  it('узнаёт открытый проект по папке в любом написании', () => {
    expect(isOpenProjectRow({ path: 'd:/мост/' }, open)).toBe(true)
    expect(isOpenProjectRow({ folders: ['D:\\Мост'], path: null }, open)).toBe(true)
    expect(isOpenProjectRow(row, open)).toBe(false)
    expect(isOpenProjectRow(row, null)).toBe(false)
  })

  it('развёрнута только у открытого проекта, и сразу', () => {
    expect(projectRowExpanded({ path: 'D:/Мост' }, open, undefined)).toBe(true)
    expect(projectRowExpanded({ path: 'D:/Мост' }, open, false)).toBe(false)
    expect(projectRowExpanded(row, open, true)).toBe(false)
  })

  it('открывает проект; чат начинает только после удачного открытия', async () => {
    const answers = [true, true, false]
    const actions = {
      create: vi.fn(),
      open: vi.fn(async () => answers.shift()!),
      pickAndOpen: vi.fn()
    }
    const release = provideProjectActions(actions)
    expect(await openProjectRow(row)).toBe(true)
    expect(requestFreshSession).not.toHaveBeenCalled()
    await openProjectRow(row, { newChat: true })
    await openProjectRow(row, { newChat: true })
    expect(actions.open).toHaveBeenCalledWith('D:/Тоннель')
    expect(requestFreshSession).toHaveBeenCalledTimes(1)

    await openProjectFolder()
    expect(actions.pickAndOpen).toHaveBeenCalledTimes(1)
    release()
    expect(await openProjectRow(row)).toBe(false)
  })

  it('отказ переименовать или убрать показан, а не проглочен', async () => {
    vi.stubGlobal('window', {
      aecpilot: {
        forgetProject: async () => ({ ok: true }),
        renameProject: async () => ({ error: 'нельзя', ok: false })
      }
    })
    expect(await renameProjectRow(row, 'Новое')).toBe(false)
    expect(notify).toHaveBeenCalledWith({ kind: 'error', message: 'нельзя' })
    expect(await forgetProjectRow(row)).toBe(true)
    vi.unstubAllGlobals()
  })
})
