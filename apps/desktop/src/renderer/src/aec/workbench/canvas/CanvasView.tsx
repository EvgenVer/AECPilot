// A canvas of the project in its own window (task T104, UR60): Excalidraw 0.18.1 with a
// Russian interface, saved by the main process into `canvases/<name>.excalidraw` and its
// images next to it. On top of Excalidraw's own tools: «Стикер» and «Лист PDF» — a page
// of a project or source PDF as a picture that remembers its file, page, size and time.
// When the file is replaced the picture is marked «файл обновлён» with «Обновить».
//
// Task T105 (UR61): a task as a live card (an `embeddable` with the link `aec-task:<id>`,
// drawn by us from the project's tasks), any object bound to a task
// (`customData.aecTask`), and comments on an object (`customData.aecComments`) with
// author, time and «решено». A card's «на холстах» opens this window on its object.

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
import type {
  CanvasComment,
  CanvasFile,
  CanvasScene,
  ProjectTask,
  WorkbenchSnapshot
} from '../../../../../shared/workbench'
import { AgentEdits } from '../AgentEdits'
import { dueState, localToday } from '../use-workbench'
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

const TASK_LINK = 'aec-task:'

/** An element changed by us: Excalidraw redraws and saves an element whose version moved. */
function touched<T extends { version: number }>(element: T, patch: Partial<T>): T {
  return {
    ...element,
    ...patch,
    version: element.version + 1,
    versionNonce: Math.floor(Math.random() * 2 ** 31),
    updated: Date.now()
  }
}

/** Task T106: a save refused because the file changed (the agent drew, another window
 *  saved). The file's elements and this window's are merged by Excalidraw's rule —
 *  the higher version of each element wins — so neither side's work is lost. */
export function mergeScenes(
  disk: readonly AnyElement[],
  mine: readonly AnyElement[]
): AnyElement[] {
  const ours = new Map(mine.map((element) => [element.id, element]))
  const out: AnyElement[] = []
  const seen = new Set<string>()
  for (const element of disk) {
    seen.add(element.id)
    const local = ours.get(element.id)
    out.push(local && Number(local.version) > Number(element.version) ? local : element)
  }
  for (const element of mine) if (!seen.has(element.id)) out.push(element)
  return out
}

function nowIso(): string {
  return new Date().toISOString()
}

function commentsOf(element: AnyElement | undefined): CanvasComment[] {
  const list = (element?.customData as { aecComments?: unknown } | undefined)?.aecComments
  return Array.isArray(list) ? (list as CanvasComment[]) : []
}

function boundTask(element: AnyElement | undefined): string | null {
  const id = (element?.customData as { aecTask?: unknown } | undefined)?.aecTask
  return typeof id === 'string' && id ? id : null
}

function randomId(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(16))
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('')
}

export function CanvasView({
  name,
  t,
  locale,
  snapshot,
  focus
}: {
  name: string
  t: WorkbenchT
  locale: string
  snapshot: WorkbenchSnapshot | null
  /** An object to show once the canvas is loaded (`?el=`). */
  focus: string
}): React.JSX.Element {
  const [loaded, setLoaded] = useState<Loaded | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [api, setApi] = useState<Api | null>(null)
  const [stale, setStale] = useState<{ id: string; missing: boolean }[]>([])
  const [view, setView] = useState({ scrollX: 0, scrollY: 0, zoom: 1 })
  const [page, setPage] = useState(1)
  const [selection, setSelection] = useState<string[]>([])
  const [comment, setComment] = useState('')
  const [asking, setAsking] = useState(false)
  const [question, setQuestion] = useState('')
  const focused = useRef(false)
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
    if (!reply.ok && reply.error.startsWith('conflict')) {
      // Someone else wrote the canvas meanwhile: take theirs, put ours on top, save again.
      const disk = await window.aecpilot.canvasRead(name)
      if (!disk.ok) {
        setError(disk.error)
        return
      }
      version.current = disk.value.version
      api.addFiles(disk.value.files.map(stamp) as never)
      for (const file of disk.value.files) savedFiles.current.add(file.id)
      const merged = mergeScenes(
        disk.value.scene.elements as unknown as AnyElement[],
        api.getSceneElementsIncludingDeleted() as unknown as AnyElement[]
      )
      // The merged scene differs from the saved one: `onChange` schedules the next save.
      savedVersion.current = -1
      api.updateScene({ elements: merged as never })
      return
    }
    if (!reply.ok) {
      setError(reply.error)
      return
    }
    setError(null)
    version.current = reply.value.version
    for (const file of fresh) savedFiles.current.add(file.id)
    void checkStale(scene)
  }, [api, name, checkStale])

  // The last stroke before the window closes is saved, not dropped with the timer
  // (review T107): closing it, or a switch of project that closes it.
  useEffect(() => {
    const flush = (): void => {
      if (!timer.current) return
      clearTimeout(timer.current)
      timer.current = null
      void save()
    }
    window.addEventListener('pagehide', flush)
    window.addEventListener('beforeunload', flush)
    return () => {
      window.removeEventListener('pagehide', flush)
      window.removeEventListener('beforeunload', flush)
      flush()
    }
  }, [save])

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
        // Merged, not replaced: what this window drew and has not saved yet stays
        // (the newer version of each element wins), and is saved on the next change.
        savedVersion.current = getSceneVersion(reply.value.scene.elements as never)
        api.updateScene({
          elements: mergeScenes(
            reply.value.scene.elements as unknown as AnyElement[],
            api.getSceneElementsIncludingDeleted() as unknown as AnyElement[]
          ) as never
        })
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
    const picked = Object.entries((appState.selectedElementIds ?? {}) as Record<string, boolean>)
      .filter(([, on]) => on)
      .map(([id]) => id)
      .sort()
    if (picked.join(',') !== selection.join(',')) setSelection(picked)
    const next = getSceneVersion(elements as never)
    if (next === savedVersion.current) return
    savedVersion.current = next
    if (timer.current) clearTimeout(timer.current)
    timer.current = setTimeout(() => {
      timer.current = null
      void save()
    }, SAVE_DELAY_MS)
  }

  // A new object (card, sticker, sheet) becomes the selected one, as a drawn shape does.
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

  /** Shows one object: scrolled into view and selected (T105, «на холстах»). */
  const show = useCallback(
    (id: string): boolean => {
      if (!api) return false
      const element = api.getSceneElements().find((one) => one.id === id)
      if (!element) return false
      api.scrollToContent(element, { fitToContent: false, animate: false })
      api.updateScene({ appState: { selectedElementIds: { [id]: true } } as never })
      return true
    },
    [api]
  )

  useEffect(() => {
    if (!api || !focus || focused.current) return
    // The scene is in Excalidraw a frame after `initialData`; try until it is.
    let tries = 0
    const tick = setInterval(() => {
      tries += 1
      if (show(focus) || tries > 40) {
        focused.current = true
        clearInterval(tick)
      }
    }, 100)
    return () => clearInterval(tick)
  }, [api, focus, show])

  useEffect(() => window.aecpilot.onCanvasFocus((request) => void show(request.element)), [show])

  const sendSelection = async (): Promise<void> => {
    // The agent reads the canvas from its file: a stroke still waiting for the save timer
    // is written first, or the agent sees the drawing without it (review T107).
    if (timer.current) {
      clearTimeout(timer.current)
      timer.current = null
      await save()
    }
    const reply = await window.aecpilot.canvasSendSelection(name, selection, question)
    if (!reply.ok) {
      setError(reply.error)
      return
    }
    setError(null)
    setNotice(t('canvas.sent', selection.length))
    setQuestion('')
    setAsking(false)
  }

  const patchSelected = (patch: (element: AnyElement) => Partial<AnyElement>): void => {
    if (!api) return
    const ids = new Set(selection)
    api.updateScene({
      elements: api
        .getSceneElements()
        .map((one) =>
          ids.has(one.id)
            ? (touched(one, patch(one as unknown as AnyElement) as never) as never)
            : one
        )
    })
  }

  const bindTo = (taskId: string): void => {
    patchSelected((element) => ({
      customData: { ...((element.customData as object) ?? {}), aecTask: taskId || undefined }
    }))
  }

  const addComment = (): void => {
    const text = comment.trim()
    if (!text || selection.length !== 1) return
    patchSelected((element) => ({
      customData: {
        ...((element.customData as object) ?? {}),
        aecComments: [...commentsOf(element), { author: t('me'), at: nowIso(), text }]
      }
    }))
    setComment('')
  }

  const resolveComment = (at: string, resolved: boolean): void => {
    patchSelected((element) => ({
      customData: {
        ...((element.customData as object) ?? {}),
        aecComments: commentsOf(element).map((one) => (one.at === at ? { ...one, resolved } : one))
      }
    }))
  }

  const addTaskCard = (taskId: string): void => {
    if (!api || !taskId) return
    const { x, y } = middle()
    const [frame] = convertToExcalidrawElements([
      { type: 'rectangle', x: x - 140, y: y - 60, width: 280, height: 120 }
    ])
    const card = { ...frame, type: 'embeddable', link: `${TASK_LINK}${taskId}` }
    api.updateScene({
      elements: [...api.getSceneElements(), card as never],
      appState: { selectedElementIds: { [card.id]: true } } as never
    })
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
    api.updateScene({
      elements: [...api.getSceneElements(), sticker, label].filter(Boolean),
      appState: { selectedElementIds: { [sticker.id]: true } } as never
    })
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
      api.updateScene({
        elements: [...api.getSceneElements(), image],
        appState: { selectedElementIds: { [image.id]: true } } as never
      })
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
  const tasks: ProjectTask[] = snapshot?.tasks ?? []
  const taskById = new Map(tasks.map((task) => [task.id, task]))
  const one = selection.length === 1 ? elements.find((el) => el.id === selection[0]) : undefined
  const oneTask = boundTask(one)
  const position = (element: AnyElement, dx = 0): { x: number; y: number } =>
    sceneCoordsToViewportCoords(
      { sceneX: Number(element.x) + dx, sceneY: Number(element.y) },
      {
        zoom: { value: view.zoom as never },
        offsetLeft: 0,
        offsetTop: 0,
        scrollX: view.scrollX,
        scrollY: view.scrollY
      }
    )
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
          <Button
            size="sm"
            variant="outline"
            disabled={selection.length === 0}
            onClick={() => setAsking((value) => !value)}
            data-testid="canvas-send"
          >
            {t('canvas.send')}
          </Button>
          <AgentEdits t={t} />
          <select
            className="border-input bg-background h-7 max-w-40 rounded-md border px-1"
            value=""
            data-testid="canvas-task-card"
            onChange={(event) => addTaskCard(event.target.value)}
          >
            <option value="">{t('canvas.taskCard')}</option>
            {tasks.map((task) => (
              <option key={task.id} value={task.id}>
                {task.title}
              </option>
            ))}
          </select>
          <select
            className="border-input bg-background h-7 max-w-40 rounded-md border px-1 disabled:opacity-50"
            value=""
            disabled={selection.length === 0}
            data-testid="canvas-bind"
            onChange={(event) => bindTo(event.target.value)}
          >
            <option value="">{t('canvas.bind')}</option>
            {tasks.map((task) => (
              <option key={task.id} value={task.id}>
                {task.title}
              </option>
            ))}
          </select>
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
      {asking && selection.length > 0 ? (
        <div
          className="border-border bg-background flex items-center gap-2 border-b px-3 py-1.5 text-xs"
          data-testid="canvas-send-panel"
        >
          <span className="text-muted-foreground shrink-0">
            {t('canvas.sendCount', selection.length)}
          </span>
          <input
            className="border-input bg-background h-7 min-w-0 flex-1 rounded-md border px-2"
            placeholder={t('canvas.sendPlaceholder')}
            value={question}
            data-testid="canvas-send-question"
            onChange={(event) => setQuestion(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter') void sendSelection()
            }}
          />
          <Button size="sm" onClick={() => void sendSelection()} data-testid="canvas-send-go">
            {t('canvas.sendGo')}
          </Button>
        </div>
      ) : null}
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
          validateEmbeddable={(link) => (link.startsWith(TASK_LINK) ? true : undefined)}
          renderEmbeddable={(element) =>
            element.link?.startsWith(TASK_LINK) ? (
              <LiveCard
                task={taskById.get(element.link.slice(TASK_LINK.length)) ?? null}
                snapshot={snapshot}
                t={t}
              />
            ) : null
          }
        />
        {elements
          .filter((element) => !element.isDeleted)
          .map((element) => {
            const open = commentsOf(element).filter((c) => !c.resolved).length
            if (open === 0) return null
            const point = position(element, Number(element.width) || 0)
            return (
              <div
                key={`c-${element.id}`}
                className="bg-primary text-primary-foreground pointer-events-none absolute z-10 rounded-full px-1.5 text-[10px] shadow"
                style={{ left: point.x - 8, top: Math.max(4, point.y - 10) }}
                data-testid="canvas-comment-badge"
              >
                💬 {open}
              </div>
            )
          })}
        {one ? (
          <aside
            className="border-border bg-background absolute top-16 right-3 z-20 flex w-72 flex-col gap-2 rounded-lg border p-3 text-xs shadow"
            data-testid="canvas-object-panel"
          >
            <div className="flex items-center gap-2">
              <span className="text-muted-foreground">{t('canvas.task')}:</span>
              <span className="truncate" data-testid="canvas-bound-task">
                {oneTask ? (taskById.get(oneTask)?.title ?? oneTask) : '—'}
              </span>
              {oneTask ? (
                <button
                  type="button"
                  className="text-muted-foreground hover:text-foreground ml-auto"
                  onClick={() => bindTo('')}
                >
                  {t('canvas.unbind')}
                </button>
              ) : null}
            </div>
            <ul
              className="flex max-h-60 flex-col gap-1.5 overflow-y-auto"
              data-testid="canvas-comments"
            >
              {commentsOf(one).map((item) => (
                <li key={item.at} className={item.resolved ? 'opacity-60' : ''}>
                  <div className="text-muted-foreground flex items-center gap-2">
                    {item.author} · {new Date(item.at).toLocaleString()}
                    <label className="ml-auto flex items-center gap-1">
                      <input
                        type="checkbox"
                        checked={!!item.resolved}
                        onChange={(event) => resolveComment(item.at, event.target.checked)}
                      />
                      {t('canvas.resolved')}
                    </label>
                  </div>
                  <div className="whitespace-pre-wrap">{item.text}</div>
                </li>
              ))}
            </ul>
            <textarea
              rows={2}
              className="border-input bg-background rounded-md border p-1"
              placeholder={t('commentPlaceholder')}
              value={comment}
              data-testid="canvas-comment-input"
              onChange={(event) => setComment(event.target.value)}
            />
            <Button size="sm" onClick={addComment} data-testid="canvas-comment-send">
              {t('addComment')}
            </Button>
          </aside>
        ) : null}
        {stale.map((mark) => {
          const element = elements.find((one) => one.id === mark.id)
          if (!element) return null
          const point = position(element)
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

/** A task as a live card on a canvas: its status, due date and people come from the
 *  project's tasks, so they change as the task does. */
function LiveCard({
  task,
  snapshot,
  t
}: {
  task: ProjectTask | null
  snapshot: WorkbenchSnapshot | null
  t: WorkbenchT
}): React.JSX.Element {
  if (!task) {
    return (
      <div className="bg-muted text-muted-foreground flex h-full items-center justify-center rounded-lg text-xs">
        {t('canvas.taskGone')}
      </div>
    )
  }
  const column = snapshot?.board.columns.find((c) => c.id === task.status)
  const people = new Map((snapshot?.people ?? []).map((person) => [person.id, person.name]))
  const due = dueState(task.due, !!column?.complete, localToday())
  return (
    <div
      className="bg-background border-border flex h-full flex-col gap-1 overflow-hidden rounded-lg border p-2 text-xs shadow-sm"
      style={{ borderLeft: `4px solid ${column?.color ?? '#8a94a0'}` }}
      data-testid="canvas-live-card"
    >
      <div className="truncate text-sm font-medium">{task.title}</div>
      <div className="text-muted-foreground" data-testid="canvas-live-status">
        {column?.label ?? task.status}
      </div>
      {task.due ? (
        <div className={due === 'overdue' ? 'text-destructive' : ''}>
          {t('due')}: {task.due}
        </div>
      ) : null}
      <div className="text-muted-foreground truncate">
        {task.assignees
          .map((id) => (id === 'agent' ? 'AECPilot' : (people.get(id) ?? id)))
          .join(', ')}
      </div>
    </div>
  )
}
