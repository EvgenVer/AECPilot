// Preload for the quick-entry window (task 3.15).
//
// Its own, deliberately tiny: the capture window has no business holding the
// ~150-member API the main window gets: send this text, hide me, and a picture of one
// window of another program (T150) — by the name the person chose, never the whole screen.

import { contextBridge, ipcRenderer } from 'electron'

import type { WindowChoice, WindowShotResult } from '../main/window-shots'

export interface QuickEntryApi {
  submit(
    text: string,
    target: 'current' | 'new',
    shotId?: string
  ): Promise<{ ok: boolean; error?: string }>
  windows(): Promise<WindowChoice[]>
  captureWindow(id: string): Promise<WindowShotResult>
  dropShot(shotId: string): Promise<void>
  hide(): void
}

const api: QuickEntryApi = {
  submit: (text, target, shotId) => ipcRenderer.invoke('quick:submit', { text, target, shotId }),
  windows: () => ipcRenderer.invoke('quick:windows'),
  captureWindow: (id) => ipcRenderer.invoke('quick:window-shot', id),
  dropShot: (shotId) => ipcRenderer.invoke('quick:window-shot-drop', shotId),
  hide: () => ipcRenderer.send('quick:hide')
}

contextBridge.exposeInMainWorld('quickEntry', api)
