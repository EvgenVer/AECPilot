// The first Ctrl+K after a start opened nothing (e2e 55.2.3): their palette must
// not sit mounted while closed, or its own clean-up timer cancels the opening.
import { act, cleanup, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import {
  $commandPaletteOpen,
  closeCommandPalette,
  openCommandPalette
} from '../../donor/store/command-palette'

import { CommandPaletteHost } from './CommandPaletteHost'

vi.mock('../../donor/app/command-palette', () => ({
  CommandPalette: () => <div data-testid="palette" />
}))

describe('CommandPaletteHost', () => {
  beforeEach(() => vi.useFakeTimers())

  afterEach(() => {
    cleanup()
    $commandPaletteOpen.set(false)
    vi.useRealTimers()
  })

  it('mounts the palette in the same step that opens it', () => {
    render(<CommandPaletteHost />)
    act(() => void vi.advanceTimersByTime(5000))
    expect(screen.queryByTestId('palette')).toBeNull()

    act(() => openCommandPalette())
    expect(screen.queryByTestId('palette')).not.toBeNull()
  })

  it('lets it fade out, then unmounts it before their one-second timer', () => {
    render(<CommandPaletteHost />)
    act(() => openCommandPalette())
    act(() => closeCommandPalette())
    act(() => void vi.advanceTimersByTime(300))
    expect(screen.queryByTestId('palette')).not.toBeNull()

    act(() => void vi.advanceTimersByTime(600))
    expect(screen.queryByTestId('palette')).toBeNull()
  })

  it('keeps it when it is opened again while fading', () => {
    render(<CommandPaletteHost />)
    act(() => openCommandPalette())
    act(() => closeCommandPalette())
    act(() => void vi.advanceTimersByTime(300))
    act(() => openCommandPalette())
    act(() => void vi.advanceTimersByTime(5000))
    expect(screen.queryByTestId('palette')).not.toBeNull()
  })
})
