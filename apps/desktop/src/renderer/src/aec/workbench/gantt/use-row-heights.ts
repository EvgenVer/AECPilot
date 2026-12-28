// How tall each row of the chart is (task T160, UR88): a long name wraps inside its cell, and
// the bar's row on the timeline is as tall as the row of the table.

import { useEffect, useRef, useState, type RefObject } from 'react'

export const ROW = 36
const PADDING = 14

export interface RowPlaces {
  tops: number[]
  heights: number[]
  total: number
  /** The row at `y`, or -1 below the last one. */
  at: (y: number) => number
}

function measure(list: HTMLElement | null): Record<string, number> {
  const heights: Record<string, number> = {}
  for (const row of list?.querySelectorAll<HTMLElement>('[data-table-row]') ?? []) {
    const texts = [...row.querySelectorAll<HTMLElement>('[data-grow]')]
    heights[row.dataset.task ?? ''] = Math.max(
      ROW,
      ...texts.map((text) => text.offsetHeight + PADDING)
    )
  }
  return heights
}

export function useRowHeights(
  list: RefObject<HTMLElement | null>,
  ids: readonly string[]
): RowPlaces {
  const [measured, setMeasured] = useState<Record<string, number>>({})
  const observer = useRef<ResizeObserver | null>(null)

  // A text that wraps differently, appears or goes away reports itself.
  useEffect(() => {
    const sizes = new ResizeObserver(() => {
      const next = measure(list.current)
      setMeasured((now) => {
        const keys = Object.keys(next)
        const same =
          keys.length === Object.keys(now).length && keys.every((id) => next[id] === now[id])
        return same ? now : next
      })
    })
    observer.current = sizes
    return () => sizes.disconnect()
  }, [list])
  useEffect(() => {
    for (const text of list.current?.querySelectorAll('[data-grow]') ?? []) {
      observer.current?.observe(text)
    }
  })

  const heights = ids.map((id) => measured[id] ?? ROW)
  const tops: number[] = []
  let total = 0
  for (const height of heights) {
    tops.push(total)
    total += height
  }
  return {
    tops,
    heights,
    total,
    at: (y) => (y < 0 ? -1 : tops.findIndex((top, i) => y < top + heights[i]))
  }
}
