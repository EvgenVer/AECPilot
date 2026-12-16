// Сворачивание в трей (задача 3G.23, D-146; решение владельца 2026-09-28 —
// «всё для Windows»). Перенос их `electron/minimize-to-tray.ts` (Hermes
// Desktop, MIT, v2026.9.24) в наш главный процесс: окно у них уже есть
// (`donor/app/settings/minimize-to-tray-setting.tsx`), ему нужен только этот
// канал. Отличия от их файла:
//   - иконка — значок самого исполняемого файла (`app.getFileIcon`): своего
//     файла иконки у приложения нет, а без иконки трея не бывает;
//   - подписи трея — наши, на языке интерфейса (`i18n.ts`) и пересобираются при его смене;
//   - нет их слежки за хозяином трея под Linux (`tray-host`) и выхода «для
//     передачи» (`isQuittingForHandoff`): ни того, ни другого у нас нет.
//   - значок нужен и «Запуску вместе с Windows» (T129, решение 0030): тогда закрытие окна
//     прячет его и без этой настройки (`setBackground`).
// Выключено по умолчанию и хранится только на этой машине — как у них.

import { app, BrowserWindow, ipcMain, Menu, nativeImage, Tray } from 'electron'
import type { NativeImage } from 'electron'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'
import { renameWithRetry } from './atomic-file'
import { mainT, onUiLanguageChange } from './i18n'

export interface MinimizeToTrayStatus {
  enabled: boolean
  available: boolean
}

interface Options {
  preferencesPath: string
  getIcon: () => Promise<NativeImage>
  restoreMainWindow: () => void
  /** «Запускать вместе с Windows» выключают и в меню значка: окна может не быть на экране. */
  stopBackground: () => void
  log: (message: string) => void
}

export function createMinimizeToTray(options: Options) {
  let enabled = false
  let background = false
  let quitting = false
  let tray: Tray | null = null
  let pending: Promise<unknown> = Promise.resolve()
  const hidden = new Set<BrowserWindow>()

  const status = (): MinimizeToTrayStatus => ({ enabled, available: !!tray && !tray.isDestroyed() })

  const broadcast = (): void => {
    for (const win of BrowserWindow.getAllWindows()) {
      if (!win.isDestroyed()) win.webContents.send('minimize-to-tray:changed', status())
    }
  }

  const released = (win: BrowserWindow): void => {
    if (hidden.delete(win) && process.platform === 'win32') win.setSkipTaskbar(false)
  }

  /** `minimized` — only those hidden by minimizing: a window closed into the background
   *  stays there when «Сворачивать в трей» alone is switched off. */
  const restoreHidden = (which: 'all' | 'minimized' = 'all'): void => {
    for (const win of [...hidden]) {
      if (win.isDestroyed()) {
        hidden.delete(win)
        continue
      }
      if (which === 'minimized' && !win.isMinimized()) continue
      released(win)
      if (win.isMinimized()) win.restore()
      win.showInactive()
    }
  }

  const restore = (): void => {
    restoreHidden()
    options.restoreMainWindow()
  }

  const destroyTray = (): void => {
    tray?.destroy()
    tray = null
  }

  /** Меню собирается заново, а не хранится: подписи зависят от языка интерфейса. */
  const trayMenu = (): Menu =>
    Menu.buildFromTemplate([
      { label: mainT('tray.show'), click: restore },
      { type: 'separator' },
      ...(background
        ? [
            {
              label: mainT('tray.startAtLogin'),
              type: 'checkbox' as const,
              checked: true,
              click: options.stopBackground
            }
          ]
        : []),
      // Обычный выход — с тем же вопросом о незаконченной работе.
      { label: mainT('tray.quit'), click: () => app.quit() }
    ])

  // Переключили язык — уже стоящий в трее значок получает меню на новом языке
  // (задача T27); следующий показ меню прочтёт его, а не старое.
  onUiLanguageChange(() => {
    if (tray && !tray.isDestroyed()) tray.setContextMenu(trayMenu())
  })

  const apply = async (): Promise<MinimizeToTrayStatus> => {
    if (!enabled && !background) {
      const hadTray = tray !== null
      restoreHidden()
      destroyTray()
      // Событие «показано», пришедшее во время сворачивания, снимает окно с учёта, хотя оно
      // осталось спрятанным: без значка в трее человек бы его больше не вернул (T124).
      const visible = BrowserWindow.getAllWindows().some(
        (win) => !win.isDestroyed() && win.isVisible()
      )
      if (hadTray && !visible) {
        options.restoreMainWindow()
      }
    } else if (!status().available && !quitting) {
      try {
        const icon = await options.getIcon()
        if (icon.isEmpty()) throw new Error('No usable tray icon')
        tray = new Tray(icon.resize({ width: 16, height: 16 }))
        tray.setToolTip('AECPilot')
        tray.setContextMenu(trayMenu())
        tray.on('click', restore)
        tray.on('double-click', restore)
      } catch (error) {
        restoreHidden()
        destroyTray()
        options.log(
          `aecpilot: tray unavailable; ordinary window behavior retained: ${String(error)}`
        )
      }
    }
    if (!enabled) restoreHidden('minimized')
    if (tray && !tray.isDestroyed()) tray.setContextMenu(trayMenu())
    broadcast()
    return status()
  }

  function registerWindow(win: BrowserWindow, { closeToTray = false } = {}): void {
    const hide = (wanted: boolean): boolean => {
      if (!wanted || !status().available || quitting) return false
      hidden.add(win)
      if (process.platform === 'win32') win.setSkipTaskbar(true)
      win.hide()
      return true
    }

    win.on('minimize', () => hide(enabled))
    if (closeToTray) {
      win.on('close', (event) => {
        if (hide(enabled || background)) event.preventDefault()
      })
    }
    // Конец сеанса Windows не обязан присылать before-quit; держать его нельзя.
    win.on('query-session-end', () => {
      quitting = true
    })
    win.on('show', () => released(win))
    win.on('restore', () => released(win))
    win.on('closed', () => hidden.delete(win))
  }

  function start(inBackground: boolean): Promise<MinimizeToTrayStatus> {
    background = inBackground
    try {
      enabled =
        (JSON.parse(readFileSync(options.preferencesPath, 'utf8')) as { enabled?: unknown })
          .enabled === true
    } catch {
      // Нет файла или он испорчен — обычное поведение окна.
    }
    const operation = apply()
    pending = operation.catch(() => undefined)
    return operation
  }

  function setBackground(on: boolean): Promise<MinimizeToTrayStatus> {
    const operation = pending.then(() => {
      background = on
      return apply()
    })
    pending = operation.catch(() => undefined)
    return operation
  }

  function setEnabled(on: boolean): Promise<MinimizeToTrayStatus> {
    // Записи из разных окон по очереди, чтобы старая не победила новую.
    const operation = pending.then(() => {
      mkdirSync(dirname(options.preferencesPath), { recursive: true })
      writeFileSync(`${options.preferencesPath}.tmp`, JSON.stringify({ enabled: on }), 'utf8')
      renameWithRetry(`${options.preferencesPath}.tmp`, options.preferencesPath)
      enabled = on
      return apply()
    })
    pending = operation.catch(() => undefined)
    return operation
  }

  ipcMain.handle('minimize-to-tray:get', status)
  ipcMain.handle('minimize-to-tray:set', (_event, on: unknown) => setEnabled(on === true))
  app.on('will-quit', destroyTray)

  return {
    start,
    setBackground,
    registerWindow,
    /** Звать только ПОСЛЕ того, как вопрос о работе принял выход: «Остаться»
     * должно оставить трей и спрятанные окна как были. */
    beginQuit: (): void => {
      quitting = true
    }
  }
}

/** Значок исполняемого файла — единственная иконка, которая у приложения есть. */
export function executableIcon(): Promise<NativeImage> {
  return app.getFileIcon(process.execPath, { size: 'small' }).catch(() => nativeImage.createEmpty())
}
