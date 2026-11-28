// Task T100: which workbench window opens and where it remembers to be.

import { describe, expect, it } from 'vitest'

import {
  DEFAULT_SIZE,
  parseWorkbenchRequest,
  rememberBounds,
  restoreBounds,
  windowKey,
  workbenchQuery
} from './workbench-windows-pure'

const SCREEN = { x: 0, y: 0, width: 1920, height: 1080 }
const SECOND = { x: 1920, y: 0, width: 2560, height: 1440 }

describe('workbench windows', () => {
  it('takes the board, the Gantt chart and a named canvas, nothing else', () => {
    expect(parseWorkbenchRequest({ view: 'board' })).toEqual({ view: 'board' })
    expect(parseWorkbenchRequest({ view: 'gantt', id: 'x' })).toEqual({ view: 'gantt' })
    expect(parseWorkbenchRequest({ view: 'canvas', id: ' Схема узла У-5 ' })).toEqual({
      view: 'canvas',
      id: 'Схема узла У-5'
    })
    for (const bad of [
      null,
      { view: 'settings' },
      { view: 'canvas' },
      { view: 'canvas', id: '../tasks' },
      { view: 'canvas', id: 'a/b' },
      { view: 'canvas', id: '.hidden' },
      { view: 'canvas', id: 'x'.repeat(200) }
    ]) {
      expect(parseWorkbenchRequest(bad)).toBeNull()
    }
  })

  it('puts the view into the query the renderer reads', () => {
    expect(workbenchQuery({ view: 'board' })).toEqual({ win: 'board' })
    expect(workbenchQuery({ view: 'canvas', id: 'План' })).toEqual({ win: 'canvas', id: 'План' })
  })

  it('keys a window by project and view, a canvas by its name too', () => {
    const a = windowKey('D:\\Проект', { view: 'board' })
    expect(windowKey('d:\\проект', { view: 'board' })).toBe(a)
    expect(windowKey('D:\\Другой', { view: 'board' })).not.toBe(a)
    expect(windowKey('D:\\Проект', { view: 'canvas', id: 'A' })).not.toBe(
      windowKey('D:\\Проект', { view: 'canvas', id: 'B' })
    )
  })

  it('restores a place on a screen, drops one on a monitor that is gone', () => {
    const onSecond = { x: 2000, y: 100, width: 1000, height: 700 }
    expect(restoreBounds(onSecond, 'board', [SCREEN, SECOND])).toEqual(onSecond)
    expect(restoreBounds(onSecond, 'board', [SCREEN])).toEqual({ width: 1000, height: 700 })
    expect(restoreBounds({ x: 'a' }, 'gantt', [SCREEN])).toEqual(DEFAULT_SIZE.gantt)
    expect(restoreBounds(undefined, 'canvas', [SCREEN])).toEqual(DEFAULT_SIZE.canvas)
    expect(restoreBounds({ x: 10, y: 10, width: 20, height: 20 }, 'board', [SCREEN])).toEqual({
      x: 10,
      y: 10,
      width: 480,
      height: 360
    })
  })

  it('keeps at most the newest places', () => {
    let file: unknown = {}
    for (let i = 0; i < 5; i++) {
      file = rememberBounds(file, `k${i}`, { x: i, y: 0, width: 500, height: 400 }, 3)
    }
    expect(Object.keys(file as object)).toEqual(['k2', 'k3', 'k4'])
    file = rememberBounds(file, 'k2', { x: 9, y: 0, width: 500, height: 400 }, 3)
    expect(Object.keys(file as object)).toEqual(['k3', 'k4', 'k2'])
  })

  it('a canvas window may be asked to show one object (T105); a bad id is dropped', () => {
    expect(parseWorkbenchRequest({ view: 'canvas', id: 'Схема', element: 'aB_3-x' })).toEqual({
      view: 'canvas',
      id: 'Схема',
      element: 'aB_3-x'
    })
    expect(parseWorkbenchRequest({ view: 'canvas', id: 'Схема', element: '../x' })).toEqual({
      view: 'canvas',
      id: 'Схема'
    })
    expect(workbenchQuery({ view: 'canvas', id: 'Схема', element: 'e1' })).toEqual({
      win: 'canvas',
      id: 'Схема',
      el: 'e1'
    })
  })
})
