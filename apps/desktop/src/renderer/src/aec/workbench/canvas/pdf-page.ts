// A PDF page as a picture for a canvas (task T104, UR60): pdf.js draws it into a canvas
// element and the window hands Excalidraw a PNG. Loaded on first use, like the viewer.

/** Pixels per PDF point: sharp enough to read a sheet's notes at 200 % zoom. */
const SCALE = 2
/** A page drawn larger than this many pixels on a side is scaled down to it. */
const MAX_SIDE = 4096

async function loadPdfjs() {
  const pdfjs = await import('pdfjs-dist')
  const worker = await import('pdfjs-dist/build/pdf.worker.min.mjs?url')
  pdfjs.GlobalWorkerOptions.workerSrc = worker.default
  return pdfjs
}

export function base64Bytes(base64: string): Uint8Array {
  const binary = atob(base64)
  const bytes = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i)
  return bytes
}

/** Page `page` (from 1) of the PDF, as a PNG data URL with its size; the page count. */
export async function renderPdfPage(
  bytes: Uint8Array,
  page: number
): Promise<{ dataURL: string; width: number; height: number; pages: number }> {
  const pdfjs = await loadPdfjs()
  const task = pdfjs.getDocument({ data: bytes })
  const doc = await task.promise
  try {
    const number = Math.min(Math.max(1, Math.round(page)), doc.numPages)
    const proxy = await doc.getPage(number)
    const natural = proxy.getViewport({ scale: 1 })
    const scale = Math.min(SCALE, MAX_SIDE / Math.max(natural.width, natural.height))
    const viewport = proxy.getViewport({ scale })
    const canvas = document.createElement('canvas')
    canvas.width = Math.ceil(viewport.width)
    canvas.height = Math.ceil(viewport.height)
    const context = canvas.getContext('2d')
    if (!context) throw new Error('no 2d context')
    await proxy.render({ canvas, canvasContext: context, viewport }).promise
    return {
      dataURL: canvas.toDataURL('image/png'),
      width: natural.width,
      height: natural.height,
      pages: doc.numPages
    }
  } finally {
    await task.destroy()
  }
}
