// The hidden canvas helper's side (task T106, `main/workbench/canvas-helper.ts`): the
// main process hands it jobs that need Excalidraw's browser code — the agent's shapes
// into elements, a Mermaid diagram into a drawing, a canvas into a PNG — and gets the
// result back. It keeps no state between jobs and shows nothing.

import { convertToExcalidrawElements, exportToBlob, restoreElements } from '@excalidraw/excalidraw'
import { parseMermaidToExcalidraw } from '@excalidraw/mermaid-to-excalidraw'

import type { CanvasFile } from '../../../../../shared/workbench'

/** A picture for a model: its longer side at most this, never blown up past 2×. */
const MAX_SIDE = 2000

type Job =
  | { kind: 'convert'; skeletons: unknown[]; anchor?: unknown }
  | { kind: 'mermaid'; definition: string; anchor?: unknown }
  | { kind: 'render'; elements: unknown[]; files: CanvasFile[] }

async function blobBase64(blob: Blob): Promise<string> {
  const bytes = new Uint8Array(await blob.arrayBuffer())
  let binary = ''
  for (let i = 0; i < bytes.length; i += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  }
  return btoa(binary)
}

/** The drawing as a canvas window would keep it: order keys (`index`) after the canvas's
 *  last element (`anchor`) and bindings repaired. Without this the new elements reuse
 *  keys the canvas already has, the canvas window repairs them, bumps their versions and
 *  saves — and the undo of the agent's request then sees a person's change (T107). */
function ordered(elements: unknown[], anchor: unknown): unknown[] {
  const fresh = elements.map((element) => ({ ...(element as object), index: null }))
  const all = restoreElements((anchor ? [anchor, ...fresh] : fresh) as never, null, {
    repairBindings: true
  })
  return anchor ? all.slice(1) : all
}

async function run(job: Job): Promise<unknown> {
  if (job.kind === 'convert') {
    return ordered(
      convertToExcalidrawElements(job.skeletons as never, { regenerateIds: true }),
      job.anchor
    )
  }
  if (job.kind === 'mermaid') {
    const parsed = await parseMermaidToExcalidraw(job.definition)
    const elements = convertToExcalidrawElements(parsed.elements as never, {
      regenerateIds: true
    })
    const files: CanvasFile[] = Object.values(parsed.files ?? {}).map((file) => ({
      id: String(file.id),
      mimeType: String(file.mimeType),
      dataURL: String(file.dataURL)
    }))
    return { elements: ordered(elements, job.anchor), files }
  }
  const files = Object.fromEntries(
    job.files.map((file) => [file.id, { ...file, created: Date.now() }])
  )
  const blob = await exportToBlob({
    elements: job.elements as never,
    files: files as never,
    appState: { exportBackground: true, viewBackgroundColor: '#ffffff' } as never,
    mimeType: 'image/png',
    exportPadding: 16,
    getDimensions: (width: number, height: number) => {
      const scale = Math.min(2, MAX_SIDE / Math.max(width, height, 1))
      return { width: width * scale, height: height * scale, scale }
    }
  })
  return { base64: await blobBase64(blob) }
}

export function startCanvasHelper(): void {
  window.aecpilot.onCanvasHelperJob((token, job) => {
    run(job as Job).then(
      (result) => window.aecpilot.canvasHelperDone(token, result, null),
      (error: unknown) =>
        window.aecpilot.canvasHelperDone(
          token,
          null,
          error instanceof Error ? error.message : String(error)
        )
    )
  })
  window.aecpilot.canvasHelperReady()
}
