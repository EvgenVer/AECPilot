// A picture of one window of another program for the quick question (task T150, UR79).
// Adapted from Hermes Desktop (MIT), apps/desktop/electron/quick-entry-window-picker.ts at
// v1.1.2: the person picks a window by its name, sees the picture and only then sends it.
//
// What stays theirs: only a window from the list just shown can be captured, its name is
// checked again at the capture (Windows gives a closed window's number to another one), the
// whole screen is never a substitute, and the picture lives in memory until it is sent.
// What differs: the list comes from Electron itself — on Windows it names the windows, so
// their separate enumeration program is not needed.

import { randomUUID } from 'node:crypto'

export interface ShotSource {
  id: string
  name: string
  thumbnail: {
    isEmpty(): boolean
    toPNG(): Buffer
    resize(options: { height: number }): { toDataURL(): string }
  }
}

export interface WindowShotDeps {
  sources(size: { width: number; height: number }): Promise<ShotSource[]>
  /** `BrowserWindow.getMediaSourceId()` of our own windows: they are not offered. */
  ownIds(): string[]
  now?: () => number
}

export interface WindowChoice {
  id: string
  name: string
}

export type WindowShotResult =
  { ok: true; shotId: string; name: string; preview: string } | { ok: false }

const CHOICE_TTL_MS = 60_000
const SHOT_TTL_MS = 10 * 60_000
/** Electron scales the picture into this box and keeps its proportions. */
const FULL = { width: 2560, height: 1600 }
const PREVIEW_HEIGHT = 80

/** «window:123:0» — the number of the window; the last part differs between calls. */
const windowNumber = (id: string): string => id.split(':').slice(0, 2).join(':')

export function createWindowShots({ sources, ownIds, now = Date.now }: WindowShotDeps) {
  let choices: { expires: number; windows: Map<string, { number: string; name: string }> } | null =
    null
  let shot: { expires: number; id: string; name: string; png: Buffer } | null = null

  return {
    async list(): Promise<WindowChoice[]> {
      const own = new Set(ownIds().map(windowNumber))
      const found = (await sources({ width: 0, height: 0 })).filter(
        (source) => source.name.trim() !== '' && !own.has(windowNumber(source.id))
      )
      const windows = new Map(
        found.map((source) => [
          randomUUID() as string,
          { number: windowNumber(source.id), name: source.name }
        ])
      )
      choices = { expires: now() + CHOICE_TTL_MS, windows }
      return [...windows].map(([id, { name }]) => ({ id, name: name.trim() }))
    },

    async capture(choiceId: unknown): Promise<WindowShotResult> {
      const choice =
        typeof choiceId === 'string' && choices && choices.expires > now()
          ? choices.windows.get(choiceId)
          : undefined
      choices = null
      if (!choice) return { ok: false }
      const source = (await sources(FULL)).find(
        (candidate) =>
          windowNumber(candidate.id) === choice.number && candidate.name === choice.name
      )
      if (!source || source.thumbnail.isEmpty()) return { ok: false }
      shot = {
        expires: now() + SHOT_TTL_MS,
        id: randomUUID(),
        name: choice.name.trim(),
        png: source.thumbnail.toPNG()
      }
      return {
        ok: true,
        shotId: shot.id,
        name: shot.name,
        preview: source.thumbnail.resize({ height: PREVIEW_HEIGHT }).toDataURL()
      }
    },

    /** The picture the person saw and is sending; it is kept until `release`. */
    read(shotId: unknown): { name: string; png: Buffer } | null {
      if (!shot || shot.id !== shotId || shot.expires <= now()) return null
      return { name: shot.name, png: shot.png }
    },

    release(shotId: unknown): void {
      if (shot?.id === shotId) shot = null
    }
  }
}
