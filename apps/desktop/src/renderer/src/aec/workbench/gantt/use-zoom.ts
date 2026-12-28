// The two scales of the Gantt window (task T161, UR88): how wide a day is on the timeline and
// how large the whole window is drawn. Both change under Ctrl with the wheel — the timeline
// under the pointer, the window from anywhere else or with Shift — and are kept.

import { useEffect, useState } from 'react'

import { clampDay, clampWindow, DAY_STEPS, wheelFactor } from './gantt-pure'

const DAY_KEY = 'aecpilot.gantt.day'
const WINDOW_KEY = 'aecpilot.gantt.zoom'
/** Until 0.4 the timeline had three steps, kept by name. */
const OLD_SCALE_KEY = 'aecpilot.gantt.scale'

function keptDay(): number {
  const kept = Number(window.localStorage.getItem(DAY_KEY))
  if (kept > 0) return clampDay(kept)
  const old = window.localStorage.getItem(OLD_SCALE_KEY)
  return old && old in DAY_STEPS ? DAY_STEPS[old as keyof typeof DAY_STEPS] : DAY_STEPS.day
}

export interface GanttZoom {
  day: number
  setDay: (day: number) => void
  scale: number
  setScale: (scale: number) => void
}

export function useGanttZoom(): GanttZoom {
  const [day, setDay] = useState(keptDay)
  const [scale, setScale] = useState(() =>
    clampWindow(Number(window.localStorage.getItem(WINDOW_KEY)) || 1)
  )
  useEffect(() => window.localStorage.setItem(DAY_KEY, String(day)), [day])
  useEffect(() => window.localStorage.setItem(WINDOW_KEY, String(scale)), [scale])
  return {
    day,
    setDay: (next) => setDay(clampDay(next)),
    scale,
    setScale: (next) => setScale(clampWindow(next))
  }
}

/** Ctrl with the wheel anywhere in the window; `onTime` says whether the pointer was over
 *  the timeline and took the turn. A plain sideways wheel goes to `onSide`. */
export function useWheel(handlers: {
  onTime: (event: WheelEvent, factor: number) => boolean
  onWindow: (factor: number) => void
  onSide: (event: WheelEvent) => boolean
}): void {
  useEffect(() => {
    const onWheel = (event: WheelEvent): void => {
      if (!event.ctrlKey) {
        if (handlers.onSide(event)) event.preventDefault()
        return
      }
      event.preventDefault()
      // Shift turns a vertical wheel into a sideways one on Windows.
      const factor = wheelFactor(event.deltaY || event.deltaX, event.deltaMode)
      if (event.shiftKey || !handlers.onTime(event, factor)) handlers.onWindow(factor)
    }
    window.addEventListener('wheel', onWheel, { passive: false })
    return () => window.removeEventListener('wheel', onWheel)
  })
}
