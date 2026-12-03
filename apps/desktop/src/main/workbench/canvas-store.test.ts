// Task T104 (UR60) on a temporary folder: a canvas file holds no image bytes, images sit
// next to it, a canvas changed on disk is not overwritten, a replaced sheet is noticed.

import {
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  symlinkSync,
  utimesSync,
  writeFileSync
} from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'

import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import {
  canvasLinks,
  canvasOfPath,
  createCanvas,
  isCanvasName,
  listCanvases,
  readCanvas,
  readLinked,
  saveCanvas,
  staleLinks
} from './canvas-store'

let vault: string
const PNG = `data:image/png;base64,${Buffer.from('png-bytes').toString('base64')}`

beforeEach(() => {
  vault = mkdtempSync(path.join(tmpdir(), 'aec-canvas-'))
})

afterEach(() => {
  rmSync(vault, { recursive: true, force: true })
})

describe('canvases on disk', () => {
  it('names: letters, digits, spaces and a few marks; nothing that leaves the folder', () => {
    expect(isCanvasName('Схема нагрузок (ред. 2)')).toBe(true)
    for (const bad of ['../x', 'a/b', '', '.hidden', 'a.files', 'x.', 'a\\b']) {
      expect(isCanvasName(bad), bad).toBe(false)
    }
    // Full review 2026-12-02 (L16a): Windows device names.
    for (const device of ['CON', 'nul', 'Com1', 'LPT9', 'aux.схема', 'PRN ']) {
      expect(isCanvasName(device), device).toBe(false)
    }
    expect(isCanvasName('Console')).toBe(true)
    expect(isCanvasName('COM10')).toBe(true)
    expect(canvasOfPath('canvases/Схема.excalidraw')).toBe('Схема')
    expect(canvasOfPath('canvases/Схема.files/abc.png')).toBe('Схема')
    expect(canvasOfPath('tasks/a.md')).toBeNull()
  })

  it('a canvas is created, listed, saved with its image next to it, and read back', async () => {
    await createCanvas(vault, 'Узел У-5')
    await expect(createCanvas(vault, 'Узел У-5')).rejects.toThrow(/exists/)
    expect((await listCanvases(vault)).map((one) => one.name)).toEqual(['Узел У-5'])

    const first = await readCanvas(vault, 'Узел У-5')
    const element = { id: 'img1', type: 'image', fileId: 'file1', x: 0, y: 0 }
    const { version } = await saveCanvas(
      vault,
      'Узел У-5',
      { elements: [element], appState: { viewBackgroundColor: '#fff', gridSize: null } },
      [{ id: 'file1', mimeType: 'image/png', dataURL: PNG }],
      first.version
    )
    const json = readFileSync(path.join(vault, 'canvases', 'Узел У-5.excalidraw'), 'utf8')
    expect(json).not.toContain('base64')
    expect(JSON.parse(json).elements).toEqual([element])
    expect(readdirSync(path.join(vault, 'canvases', 'Узел У-5.files'))).toEqual(['file1.png'])

    const again = await readCanvas(vault, 'Узел У-5')
    expect(again.version).toBe(version)
    expect(again.files).toEqual([{ id: 'file1', mimeType: 'image/png', dataURL: PNG }])
  })

  it('a canvas changed on disk after the window loaded it is not overwritten', async () => {
    await createCanvas(vault, 'Схема')
    const loaded = await readCanvas(vault, 'Схема')
    const file = path.join(vault, 'canvases', 'Схема.excalidraw')
    writeFileSync(file, JSON.stringify({ elements: [{ id: 'outside' }] }))
    await expect(
      saveCanvas(vault, 'Схема', { elements: [], appState: {} }, [], loaded.version)
    ).rejects.toThrow(/conflict/)
    expect(readFileSync(file, 'utf8')).toContain('outside')
  })

  it('an image id or type that could leave the folder is not written', async () => {
    await createCanvas(vault, 'Схема')
    await saveCanvas(
      vault,
      'Схема',
      { elements: [], appState: {} },
      [
        { id: '../evil', mimeType: 'image/png', dataURL: PNG },
        { id: 'ok', mimeType: 'text/html', dataURL: 'data:text/html;base64,AA==' }
      ],
      null
    )
    expect(readdirSync(path.join(vault, 'canvases'))).toEqual(['Схема.excalidraw'])
  })

  it('a link that leaves the project through a junction is not read (stage 5 security review)', async () => {
    // A `.excalidraw` file anyone with write access authors names the linked file; a
    // junction inside the project must not turn it into a read of any file on the disk.
    const outside = mkdtempSync(path.join(tmpdir(), 'aec-canvas-outside-'))
    try {
      writeFileSync(path.join(outside, 'secret.pdf'), '%PDF-1 secret')
      symlinkSync(outside, path.join(vault, 'link'), 'junction')
      await expect(
        readLinked(vault, [], { source: 'project', path: 'link/secret.pdf' })
      ).rejects.toThrow()
    } finally {
      rmSync(path.join(vault, 'link'), { force: true, recursive: false })
      rmSync(outside, { recursive: true, force: true })
    }
  })

  it('a sheet replaced after it was put on the canvas is noticed', async () => {
    mkdirSync(path.join(vault, 'КЖ'))
    const sheet = path.join(vault, 'КЖ', 'лист 3.pdf')
    writeFileSync(sheet, '%PDF-1 first')
    const { size, mtimeMs } = await readLinked(vault, [], {
      source: 'project',
      path: 'КЖ/лист 3.pdf'
    })
    const element = {
      id: 'page',
      customData: {
        aecSource: { source: 'project', path: 'КЖ/лист 3.pdf', page: 1, size, mtimeMs }
      }
    }
    expect(await staleLinks(vault, [], [element])).toEqual([])
    writeFileSync(sheet, '%PDF-1 second edition')
    utimesSync(sheet, new Date(), new Date(Date.now() + 5000))
    expect(await staleLinks(vault, [], [element])).toEqual([{ id: 'page', missing: false }])
    rmSync(sheet)
    expect(await staleLinks(vault, [], [element])).toEqual([{ id: 'page', missing: true }])
  })

  it('finds where a task is: its live card and objects bound to it (T105)', async () => {
    await createCanvas(vault, 'Схема')
    await createCanvas(vault, 'Другой')
    await saveCanvas(
      vault,
      'Схема',
      {
        elements: [
          { id: 'card1', type: 'embeddable', link: 'aec-task:t-1' },
          { id: 'node', type: 'ellipse', customData: { aecTask: 't-1' } },
          { id: 'gone', type: 'ellipse', customData: { aecTask: 't-1' }, isDeleted: true },
          { id: 'other', type: 'ellipse', customData: { aecTask: 't-2' } }
        ],
        appState: {}
      },
      [],
      null
    )
    expect(await canvasLinks(vault, 't-1')).toEqual([
      { canvas: 'Схема', element: 'card1', kind: 'card' },
      { canvas: 'Схема', element: 'node', kind: 'bound' }
    ])
    expect(await canvasLinks(vault, '')).toEqual([])
  })
})
