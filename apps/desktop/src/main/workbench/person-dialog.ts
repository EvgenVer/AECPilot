// The person's answer to the agent's delete or bulk change (UR62, task T99): a modal
// dialog over the window the person is looking at. Kept apart from `workbench-host.ts`
// so it is tested on its own with a stand-in Electron (review T107).

import { BrowserWindow, dialog } from 'electron'

import { mainT } from '../i18n'

/** A «yes» later than this is no longer an answer: the core's call (900 s,
 *  `register-aec-workbench.mjs`) has given up, and the agent has moved on. */
export const ANSWER_DEADLINE_MS = 840_000

/** One dialog at a time: parallel tool calls would stack them on top of each other. */
let asking: Promise<unknown> = Promise.resolve()

/** Asks the person; «Отклонить» is the default and the Escape answer. */
export function askPerson(question: { message: string; detail: string }): Promise<boolean> {
  const next = asking.then(() => askNow(question))
  asking = next.catch(() => undefined)
  return next
}

/** The window the person is looking at: the focused one, else a visible one, else the
 *  main window brought back from the tray. Never a hidden helper (quick entry, HUD). */
export function dialogParent(): BrowserWindow | undefined {
  const focused = BrowserWindow.getFocusedWindow()
  if (focused?.isVisible()) return focused
  const windows = BrowserWindow.getAllWindows().filter((win) => !win.isDestroyed())
  const visible = windows.find((win) => win.isVisible() && !win.isMinimized())
  if (visible) return visible
  const main =
    windows.find(
      (win) => !/quick-entry|server-keys|workbench.html|[?&]win=/.test(win.webContents.getURL())
    ) ?? windows[0]
  if (main) {
    main.show()
    main.focus()
  }
  return main
}

async function askNow(question: { message: string; detail: string }): Promise<boolean> {
  const asked = Date.now()
  const options: Electron.MessageBoxOptions = {
    type: 'question',
    title: mainT('tasks.agent.dialogTitle'),
    buttons: [mainT('tasks.agent.allow'), mainT('tasks.agent.deny')],
    defaultId: 1,
    cancelId: 1,
    noLink: true,
    message: question.message,
    detail: question.detail
  }
  const parent = dialogParent()
  const { response } = parent
    ? await dialog.showMessageBox(parent, options)
    : await dialog.showMessageBox(options)
  return response === 0 && Date.now() - asked < ANSWER_DEADLINE_MS
}
