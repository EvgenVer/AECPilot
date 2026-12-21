// The width of the Gantt chart's task column (task T140, UR59): dragged with the mouse or
// the arrow keys, fitted to the longest name by a double click, kept between openings.

import { useState, type RefObject } from 'react'

const KEY = 'aecpilot.gantt.titles'
const INITIAL = 340
const MIN = 180
const MAX = 1200

const clamp = (width: number): number => Math.round(Math.min(MAX, Math.max(MIN, width)))

export interface TitleColumn {
  width: number
  drag: (event: React.PointerEvent) => void
  fit: () => void
  keys: (event: React.KeyboardEvent) => void
}

export function useTitleColumn(list: RefObject<HTMLElement | null>): TitleColumn {
  const [width, setWidth] = useState(() =>
    clamp(Number(window.localStorage.getItem(KEY)) || INITIAL)
  )
  const keep = (next: number): void => {
    setWidth(clamp(next))
    window.localStorage.setItem(KEY, String(clamp(next)))
  }

  return {
    width,
    drag: (event) => {
      if (event.button !== 0) return
      event.preventDefault()
      const from = event.clientX
      const onMove = (move: PointerEvent): void => keep(width + move.clientX - from)
      const onUp = (): void => {
        window.removeEventListener('pointermove', onMove)
        window.removeEventListener('pointerup', onUp)
        window.removeEventListener('pointercancel', onUp)
      }
      window.addEventListener('pointermove', onMove)
      window.addEventListener('pointerup', onUp)
      window.addEventListener('pointercancel', onUp)
    },
    fit: () => {
      const names = [...(list.current?.querySelectorAll<HTMLElement>('.gantt-title') ?? [])]
      const missing = Math.max(0, ...names.map((name) => name.scrollWidth - name.clientWidth))
      if (missing) keep(width + missing + 2)
    },
    keys: (event) => {
      const by = event.key === 'ArrowLeft' ? -16 : event.key === 'ArrowRight' ? 16 : 0
      if (!by) return
      event.preventDefault()
      keep(width + by)
    }
  }
}
