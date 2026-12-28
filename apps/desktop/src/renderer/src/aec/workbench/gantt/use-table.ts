// The table's layout as the person left it (task T160, UR88): column widths dragged with the
// mouse or the arrow keys, their order, what is hidden. Kept between openings.

import { useEffect, useMemo, useState, type RefObject } from 'react'

import {
  carryColumn,
  clampWidth,
  DEFAULT_LAYOUT,
  parseLayout,
  placeColumns,
  type ColumnId,
  type PlacedColumn,
  type TableLayout
} from './table-pure'

const KEY = 'aecpilot.gantt.table'
/** The timeline always keeps a quarter of the window; a wider table scrolls inside itself. */
const SHARE = 0.75

export interface GanttTable {
  columns: PlacedColumn[]
  layout: TableLayout
  /** Width of all columns, and of the part of them on screen. */
  total: number
  pane: number
  offset: number
  scrollTo: (offset: number) => void
  reveal: (id: ColumnId) => void
  toggle: (id: ColumnId) => void
  reset: () => void
  resize: (id: ColumnId, event: React.PointerEvent) => void
  resizeBy: (id: ColumnId, by: number) => void
  fit: (id: ColumnId) => void
  carry: (id: ColumnId, event: React.PointerEvent) => void
}

/** Follows the pointer until it is released. */
function follow(onMove: (event: PointerEvent) => void): void {
  const stop = (): void => {
    window.removeEventListener('pointermove', onMove)
    window.removeEventListener('pointerup', stop)
    window.removeEventListener('pointercancel', stop)
  }
  window.addEventListener('pointermove', onMove)
  window.addEventListener('pointerup', stop)
  window.addEventListener('pointercancel', stop)
}

/** `scale` is the window's own scale: the pointer moves in screen pixels, columns do not. */
export function useTable(
  scroller: RefObject<HTMLElement | null>,
  mounted: boolean,
  scale: number
): GanttTable {
  const [layout, setLayout] = useState(() => parseLayout(window.localStorage.getItem(KEY)))
  const [room, setRoom] = useState(1200)
  const [wanted, setWanted] = useState(0)

  useEffect(() => {
    window.localStorage.setItem(KEY, JSON.stringify(layout))
  }, [layout])
  useEffect(() => {
    const box = scroller.current
    if (!box) return
    const read = (): void => setRoom(box.clientWidth)
    read()
    const size = new ResizeObserver(read)
    size.observe(box)
    return () => size.disconnect()
  }, [scroller, mounted])

  const columns = useMemo(() => placeColumns(layout), [layout])
  const last = columns[columns.length - 1]
  const total = last.left + last.width
  const pane = Math.min(total, Math.max(200, Math.round(room * SHARE)))
  const offset = Math.min(wanted, total - pane)
  const scrollTo = (next: number): void => setWanted(Math.min(total - pane, Math.max(0, next)))
  const setWidth = (id: ColumnId, width: number): void =>
    setLayout((now) => ({ ...now, widths: { ...now.widths, [id]: clampWidth(id, width) } }))

  return {
    columns,
    layout,
    total,
    pane,
    offset,
    scrollTo,
    reveal: (id) => {
      const column = columns.find((one) => one.id === id)
      if (!column || id === 'title') return
      // The name stays over the left side of a scrolled table.
      const free = pane - columns[0].width
      if (column.left - offset < columns[0].width) scrollTo(column.left - columns[0].width)
      else if (column.left + column.width - offset > pane && column.width < free) {
        scrollTo(column.left + column.width - pane)
      }
    },
    toggle: (id) =>
      setLayout((now) => ({
        ...now,
        shown: now.shown.includes(id) ? now.shown.filter((one) => one !== id) : [...now.shown, id]
      })),
    reset: () => {
      setLayout(DEFAULT_LAYOUT)
      setWanted(0)
    },
    resize: (id, event) => {
      if (event.button !== 0) return
      event.preventDefault()
      event.stopPropagation()
      const from = event.clientX
      const width = layout.widths[id]
      follow((move) => setWidth(id, width + (move.clientX - from) / scale))
    },
    resizeBy: (id, by) => setWidth(id, layout.widths[id] + by),
    fit: (id) => {
      const cells = scroller.current?.querySelectorAll<HTMLElement>(`[data-cell=${id}]`) ?? []
      const needed = [...cells].flatMap((cell) => {
        const text = cell.querySelector<HTMLElement>('[data-grow]')
        if (!text?.parentElement) return []
        const around = cell.offsetWidth - text.parentElement.clientWidth
        text.style.cssText = 'width:max-content;max-width:none;white-space:nowrap'
        const natural = text.offsetWidth
        text.style.cssText = ''
        return [around + natural + 2]
      })
      setWidth(id, needed.length ? Math.max(...needed) : DEFAULT_LAYOUT.widths[id])
    },
    carry: (id, event) => {
      const head = event.currentTarget.closest<HTMLElement>('[data-table-columns]')
      if (event.button !== 0 || !head || id === 'title') return
      event.preventDefault()
      const from = event.clientX
      let moved = false
      follow((move) => {
        if (!moved && Math.abs(move.clientX - from) < 4) return
        moved = true
        const x = (move.clientX - head.getBoundingClientRect().left) / scale
        setLayout((now) => carryColumn(now, id, x))
      })
    }
  }
}
