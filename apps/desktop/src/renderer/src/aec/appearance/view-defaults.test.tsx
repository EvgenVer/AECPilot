// Задача T124. Засев своих умолчаний нового вида — и тот же способ его испортить, что у темы:
// перезаписать выбор человека. Плюс свой: после засева человек выбирает их умолчание (синий,
// подробный режим), оно хранится отсутствием ключа, и повторный засев не должен его отнять.
//
// Файл .tsx, потому что нужен DOM (localStorage).

import { beforeEach, describe, expect, it, vi } from 'vitest'

import { seedViewDefaults, VIEW_DEFAULTS_SEEDED_KEY } from './view-defaults'

const ACCENT_KEY = 'hermes.desktop.portalAccent.v1'
const MODE_KEY = 'hermes.desktop.interfaceMode.v1'

beforeEach(() => {
  window.localStorage.clear()
})

describe('seedViewDefaults', () => {
  it('на чистой установке ставит оранжевый цвет и простой режим', () => {
    expect(seedViewDefaults()).toBe(2)
    expect(window.localStorage.getItem(ACCENT_KEY)).toBe('orange')
    expect(window.localStorage.getItem(MODE_KEY)).toBe('simple')
  })

  it('выбранный человеком цвет не трогает', () => {
    window.localStorage.setItem(ACCENT_KEY, 'green')

    expect(seedViewDefaults()).toBe(1)
    expect(window.localStorage.getItem(ACCENT_KEY)).toBe('green')
  })

  it('после засева их умолчание, выбранное человеком (нет ключа), остаётся', () => {
    seedViewDefaults()
    window.localStorage.removeItem(ACCENT_KEY)
    window.localStorage.removeItem(MODE_KEY)

    expect(seedViewDefaults()).toBe(0)
    expect(window.localStorage.getItem(ACCENT_KEY)).toBeNull()
    expect(window.localStorage.getItem(MODE_KEY)).toBeNull()
    expect(window.localStorage.getItem(VIEW_DEFAULTS_SEEDED_KEY)).toBe('1')
  })

  it('засеянные значения читают их хранилища на загрузке', async () => {
    seedViewDefaults()
    vi.resetModules()
    const accent = await import('../../donor/store/portal-accent')
    const mode = await import('../../donor/store/interface-mode')

    expect(accent.$portalAccent.get()).toBe('orange')
    expect(mode.$interfaceMode.get()).toBe('simple')
  })
})
