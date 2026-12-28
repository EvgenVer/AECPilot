// Task T140: a bar outside the part of the timeline on screen. Its row shows a pointer with
// the bar's date at the side it is on; a click brings the bar into view. Without it a plan
// of another month looked like an empty chart. Kept apart from the chart, so that scrolling
// draws only these few labels again.

import { useEffect, useState } from 'react'

export interface HintRow {
  id: string
  title: string
  /** The task's row. */
  top: number
  height: number
  /** The bar's edges on the chart, pixels. */
  left: number
  right: number
  from: string
  to: string
}

export function OffscreenHints({
  rows,
  scroller,
  titlesWidth,
  label,
  onReveal
}: {
  rows: readonly (HintRow | null)[]
  scroller: React.RefObject<HTMLDivElement | null>
  titlesWidth: number
  label: (title: string) => string
  onReveal: (left: number) => void
}): React.JSX.Element {
  const [view, setView] = useState({ left: 0, width: 0 })
  useEffect(() => {
    const box = scroller.current
    if (!box) return
    const read = (): void =>
      setView((now) =>
        now.left === box.scrollLeft && now.width === box.clientWidth
          ? now
          : { left: box.scrollLeft, width: box.clientWidth }
      )
    read()
    const size = new ResizeObserver(read)
    size.observe(box)
    box.addEventListener('scroll', read, { passive: true })
    return () => {
      size.disconnect()
      box.removeEventListener('scroll', read)
    }
  }, [scroller])

  const from = view.left
  const to = view.left + view.width - titlesWidth
  return (
    <>
      {rows.map((row) => {
        if (!row || view.width === 0 || (row.right > from + 4 && row.left < to - 4)) return null
        const before = row.right <= from + 4
        return (
          <button
            key={row.id}
            type="button"
            className="gantt-off"
            style={{
              top: row.top,
              height: row.height,
              ...(before ? { left: from + 4 } : { left: to - 4, transform: 'translateX(-100%)' })
            }}
            title={label(row.title)}
            data-testid="gantt-off"
            data-task={row.id}
            onClick={() => onReveal(row.left)}
          >
            {before ? `‹ ${row.to}` : `${row.from} ›`}
          </button>
        )
      })}
    </>
  )
}
