// A canvas of the project in its own window (task T104, UR60): Excalidraw 0.18.1 with a
// Russian interface, saved by the main process into `canvases/<name>.excalidraw` and its
// images next to it. On top of Excalidraw's own tools: «Стикер» and «Лист PDF» — a page
// of a project or source PDF as a picture that remembers its file, page, size and time.
// When the file is replaced the picture is marked «файл обновлён» with «Обновить».

import {
  convertToExcalidrawElements,
  Excalidraw,
  getNonDeletedElements,
  getSceneVersion,
  sceneCoordsToViewportCoords,
  viewportCoordsToSceneCoords
} from '@excalidraw/excalidraw'
import '@excalidraw/excalidraw/index.css'
import type { ExcalidrawImperativeAPI } from '@excalidraw/excalidraw/types'
import { useCallback, useEffect, useRef, useState } from 'react'

import { Button } from '../../../donor/components/ui/button'
import type { CanvasFile, CanvasScene } from '../../../../../shared/workbench'
import type { WorkbenchT } from '../i18n'

import { base64Bytes, renderPdfPage } from './pdf-page'

/** A save waits this long after the last change: one write per gesture, not per frame. */
const SAVE_DELAY_MS = 700

type Api = ExcalidrawImperativeAPI
type Loaded = { scene: CanvasScene; files: CanvasFile[]; version: string }
// Excalidraw's element and file types are its own; the main process treats them as data.
type AnyElement = Record<string, unknown> & { id: string; isDeleted?: boolean; fileId?: string }

/** Excalidraw's «when the file was added»; outside the component, where it is no render. */
function stamp<T extends object>(file: T): T & { created: number } {
  return { ...file, created: Date.now() }
}

function randomId(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(16))
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('')
}

export function CanvasView({
  name,
  t,
  locale
}: {
  name: string
  t: WorkbenchT
  locale: string
}): React.JSX.Element {
  const [loaded, setLoaded] = useState<Loaded | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [api, setApi] = useState<Api | null>(null)
  const [stale, setStale] = useState<{ id: string; missing: boolean }[]>([])
  const [view, setView] = useState({ scrollX: 0, scrollY: 0, zoom: 1 })
  const [page, setPage] = useState(1)
  const version = useRef<string | null>(null)
  const savedVersion = useRef<number>(-1)
  const savedFiles = useRef(new Set<string>())
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const dark = document.documentElement.classList.contains('dark')

  useEffect(() => {
    document.title = t('windowCanvas', name)
    let alive = true
    void window.aecpilot.canvasRead(name).then((reply) => {
      if (!alive) return
      if (!reply.ok) {
        setError(reply.error)
        return
      }
      version.current = reply.value.version
      savedFiles.current = new Set(reply.value.files.map((file) => file.id))
      savedVersion.current = getSceneVersion(reply.value.scene.elements as never)
      setLoaded(reply.value)
    })
    return () => {
      alive = false
    }
  }, [name, t])

  const checkStale = useCallback(async (scene: CanvasScene): Promise<void> => {
    const reply = await window.aecpilot.canvasStale(scene)
    if (reply.ok) setStale(reply.value)
  }, [])

  useEffect(() => {
    if (!loaded) return
    let alive = true
    void window.aecpilot.canvasStale(loaded.scene).then((reply) => {
      if (alive && reply.ok) setStale(reply.value)
    })
    return () => {
      alive = false
    }
  }, [loaded])

  // A sheet replaced in the project or a source: checked when files of the project change
  // and when the person comes back to the window (a source outside the project is not
  // watched).
  useEffect(() => {
    if (!api) return
    const recheck = (): void => {
      const elements = getNonDeletedElements(api.getSceneElements()) as unknown as AnyElement[]
      void checkStale({ elements, appState: {} })
    }
    const stop = window.aecpilot.onVaultChanged((paths) => {
      if (paths.some((rel) => !rel.startsWith('canvases/'))) recheck()
    })
    window.addEventListener('focus', recheck)
    return () => {
      stop()
      window.removeEventListener('focus', recheck)
    }
  }, [api, checkStale])

  const save = useCallback(async (): Promise<void> => {
    if (!api) return
    const elements = getNonDeletedElements(api.getSceneElements()) as unknown as AnyElement[]
    const appState = api.getAppState()
    const files = api.getFiles()
    const used = new Set(elements.map((element) => element.fileId).filter(Boolean) as string[])
    const fresh: CanvasFile[] = [...used]
      .filter((id) => !savedFiles.current.has(id) && files[id])
      .map((id) => ({ id, mimeType: files[id].mimeType, dataURL: files[id].dataURL as string }))
    const scene: CanvasScene = {
      elements,
      appState: { viewBackgroundColor: appState.viewBackgroundColor, gridSize: appState.gridSize }
    }
    const reply = await window.aecpilot.canvasSave(name, scene, fresh, version.current)
    if (!reply.ok) {
      setError(reply.error)
      return
    }
    setError(null)
    version.current = reply.value.version
    for (const file of fresh) savedFiles.current.add(file.id)
    void checkStale(scene)
  }, [api, name, checkStale])

  // Changes made outside this window (another window, the agent, a file copied in).
  useEffect(() => {
    if (!api) return
    return window.aecpilot.onCanvasChanged((change) => {
      if (change.name !== name || timer.current) return
      void window.aecpilot.canvasRead(name).then((reply) => {
        if (!reply.ok || reply.value.version === version.current) return
        version.current = reply.value.version
        api.addFiles(reply.value.files.map(stamp) as never)
        for (const file of reply.value.files) savedFiles.current.add(file.id)
        api.updateScene({ elements: reply.value.scene.elements as never })
        savedVersion.current = getSceneVersion(reply.value.scene.elements as never)
        void checkStale(reply.value.scene)
      })
    })
  }, [api, name, checkStale])

  const onChange = (elements: readonly unknown[], appState: Record<string, unknown>): void => {
    const zoom = (appState.zoom as { value: number }).value
    const scrollX = appState.scrollX as number
    const scrollY = appState.scrollY as number
    if (zoom !== view.zoom || scrollX !== view.scrollX || scrollY !== view.scrollY) {
      setView({ zoom, scrollX, scrollY })
    }
    const next = getSceneVersion(elements as never)
    if (next === savedVersion.current) return
    savedVersion.current = next
    if (timer.current) clearTimeout(timer.current)
    timer.current = setTimeout(() => {
      timer.current = null
      void save()
    }, SAVE_DELAY_MS)
  }

  /** The point of the scene at the middle of the window. */
  const middle = (): { x: number; y: number } => {
    if (!api) return { x: 0, y: 0 }
    const state = api.getAppState()
    const point = viewportCoordsToSceneCoords(
      { clientX: state.width / 2 + state.offsetLeft, clientY: state.height / 2 + state.offsetTop },
      state
    )
    return { x: point.x, y: point.y }
  }

  const addSticker = (): void => {
    if (!api) return
    const { x, y } = middle()
    const [sticker, label] = convertToExcalidrawElements([
      {
        type: 'rectangle',
        x: x - 100,
        y: y - 60,
        width: 200,
        height: 120,
        backgroundColor: '#ffec99',
        fillStyle: 'solid',
        strokeColor: '#f08c00',
        roundness: { type: 3 },
        customData: { aecKind: 'sticker' },
        label: { text: t('canvas.stickerText') }
      }
    ])
    api.updateScene({ elements: [...api.getSceneElements(), sticker, label].filter(Boolean) })
    api.setActiveTool({ type: 'selection' })
  }

  const pdfImage = async (
    link: { source: string; path: string },
    pageNumber: number
  ): Promise<{
    file: CanvasFile
    width: number
    height: number
    link: Record<string, unknown>
  }> => {
    const read = await window.aecpilot.canvasReadLinked(link.source, link.path)
    if (!read.ok) throw new Error(read.error)
    const drawn = await renderPdfPage(base64Bytes(read.value.base64), pageNumber)
    return {
      file: { id: randomId(), mimeType: 'image/png', dataURL: drawn.dataURL },
      width: drawn.width,
      height: drawn.height,
      link: {
        source: link.source,
        path: link.path,
        page: Math.min(pageNumber, drawn.pages),
        size: read.value.size,
        mtimeMs: read.value.mtimeMs
      }
    }
  }

  const addPdfPage = async (): Promise<void> => {
    if (!api) return
    const picked = await window.aecpilot.canvasPickFile(name)
    if (!picked.ok) {
      setError(picked.error)
      return
    }
    if (!picked.value) return
    try {
      const made = await pdfImage(picked.value, page)
      api.addFiles([stamp(made.file)] as never)
      const { x, y } = middle()
      const [image] = convertToExcalidrawElements([
        {
          type: 'image',
          fileId: made.file.id as never,
          x: x - made.width / 2,
          y: y - made.height / 2,
          width: made.width,
          height: made.height,
          customData: { aecSource: made.link }
        }
      ])
      api.updateScene({ elements: [...api.getSceneElements(), image] })
      setNotice(t('canvas.pdfAdded', String(made.link.path), Number(made.link.page)))
      setError(null)
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : String(failure))
    }
  }

  /** «Обновить»: the page drawn again from the file as it is now. */
  const refresh = async (id: string): Promise<void> => {
    if (!api) return
    const element = api.getSceneElements().find((one) => one.id === id) as unknown as
      AnyElement | undefined
    const link = (element?.customData as { aecSource?: Record<string, unknown> } | undefined)
      ?.aecSource
    if (!element || !link) return
    try {
      const made = await pdfImage(
        { source: String(link.source), path: String(link.path) },
        Number(link.page) || 1
      )
      api.addFiles([stamp(made.file)] as never)
      api.updateScene({
        elements: api.getSceneElements().map((one) =>
          one.id === id
            ? ({
                ...one,
                fileId: made.file.id,
                customData: { ...(one.customData ?? {}), aecSource: made.link },
                version: one.version + 1,
                versionNonce: Math.floor(Math.random() * 2 ** 31)
              } as never)
            : one
        )
      })
      setStale((current) => current.filter((one) => one.id !== id))
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : String(failure))
    }
  }

  if (error && !loaded) {
    return (
      <div className="text-destructive flex h-screen items-center justify-center text-sm">
        {error}
      </div>
    )
  }
  if (!loaded) {
    return (
      <div className="text-muted-foreground flex h-screen items-center justify-center text-sm">
        {t('loading')}
      </div>
    )
  }

  const elements = api ? (api.getSceneElements() as unknown as AnyElement[]) : []
  return (
    <div className="flex h-screen flex-col" data-testid="canvas">
      <header className="border-border bg-background flex items-center gap-2 border-b px-3 py-1.5">
        <h1 className="truncate text-sm font-semibold" data-testid="canvas-name">
          {name}
        </h1>
        {error ? (
          <span className="text-destructive truncate text-xs" role="alert">
            {error}
          </span>
        ) : notice ? (
          <span className="text-muted-foreground truncate text-xs" data-testid="canvas-notice">
            {notice}
          </span>
        ) : null}
        <div className="ml-auto flex items-center gap-2 text-xs">
          <Button size="sm" variant="outline" onClick={addSticker} data-testid="canvas-sticker">
            {t('canvas.sticker')}
          </Button>
          <label className="flex items-center gap-1">
            {t('canvas.page')}
            <input
              type="number"
              min={1}
              value={page}
              className="border-input bg-background h-7 w-14 rounded-md border px-1"
              data-testid="canvas-page"
              onChange={(event) => setPage(Math.max(1, Number(event.target.value) || 1))}
            />
          </label>
          <Button
            size="sm"
            variant="outline"
            onClick={() => void addPdfPage()}
            data-testid="canvas-pdf"
          >
            {t('canvas.pdf')}
          </Button>
        </div>
      </header>
      <div className="relative min-h-0 flex-1">
        <Excalidraw
          excalidrawAPI={setApi}
          initialData={{
            elements: loaded.scene.elements as never,
            appState: { ...loaded.scene.appState, theme: dark ? 'dark' : 'light' } as never,
            files: Object.fromEntries(loaded.files.map((file) => [file.id, stamp(file)])) as never,
            scrollToContent: true
          }}
          langCode={locale.startsWith('ru') ? 'ru-RU' : 'en'}
          theme={dark ? 'dark' : 'light'}
          onChange={(next, appState) =>
            onChange(next, appState as unknown as Record<string, unknown>)
          }
          UIOptions={{ canvasActions: { loadScene: false, saveToActiveFile: false } }}
        />
        {stale.map((mark) => {
          const element = elements.find((one) => one.id === mark.id)
          if (!element) return null
          const point = sceneCoordsToViewportCoords(
            { sceneX: Number(element.x), sceneY: Number(element.y) },
            {
              zoom: { value: view.zoom as never },
              offsetLeft: 0,
              offsetTop: 0,
              scrollX: view.scrollX,
              scrollY: view.scrollY
            }
          )
          return (
            <div
              key={mark.id}
              className="bg-destructive text-destructive-foreground absolute z-10 flex items-center gap-2 rounded px-2 py-0.5 text-xs shadow"
              style={{ left: Math.max(4, point.x), top: Math.max(4, point.y - 26) }}
              data-testid="canvas-stale"
            >
              {mark.missing ? t('canvas.fileMissing') : t('canvas.fileUpdated')}
              {mark.missing ? null : (
                <button
                  type="button"
                  className="underline"
                  data-testid="canvas-refresh"
                  onClick={() => void refresh(mark.id)}
                >
                  {t('canvas.refresh')}
                </button>
              )}
            </div>
          )
        })}
      </div>
    </div>
  )
}
