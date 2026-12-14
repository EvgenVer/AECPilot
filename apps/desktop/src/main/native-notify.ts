// Уведомления операционной системы (задача 3.28) — сторона Electron.
//
// ЗАЧЕМ. Ночной прогон длится часами, и человек в это время в другом окне или
// вообще не за столом. Тост системы — единственный способ сказать «готово» тому,
// кто не смотрит на приложение. Их хранилище уведомлений (`store/
// native-notifications.ts`) уже решает КОГДА и КОМУ: переключатели по видам,
// молчание, пока окно на виду, защита от повторов. Здесь — только показ.
//
// ЧТО ДЕЛАЕТ ЩЕЛЧОК. Уведомление приходит снаружи приложения, поэтому щелчок по
// нему обязан привести человека туда, где событие произошло: окно поднимается,
// и в рендерер уходит номер сессии — их `onFocusSession` открывает её РЯДОМ с
// тем, что уже на экране, а не поверх (их решение, см. use-desktop-integrations).
//
// ПРО КНОПКИ В ТОСТЕ. `actions` в Electron — только macOS; на Windows они не
// рисуются, и событие `action` там не приходит. Это не наш недосмотр и не то,
// что можно обойти в рендерере: кнопки на Windows требуют собственного XML
// тоста мимо Electron. Поэтому щелчок по телу уведомления сделан САМОСТОЯТЕЛЬНЫМ
// путём — он приводит к сессии, где ответ на запрос виден и так.

import { app, BrowserWindow, Notification } from 'electron'

import { planNotification, type NotifyRequest } from './notify-pure'

/** Идентификатор приложения для Windows. Без него система не покажет тост:
 * она сопоставляет уведомление с ярлыком в меню «Пуск» по этому имени.
 *
 * ВАЖНО при сборке инсталлятора (задачи 6.2/3.21): `appId` установщика должен
 * совпадать с этой строкой, иначе уведомления перестанут появляться у
 * установленного приложения, продолжая работать у разработчика. */
export const APP_USER_MODEL_ID = 'com.aecpilot.desktop'

/** Поднимает главное окно — щелчок по уведомлению должен показать то, о чём оно.
 * Его даёт `index.ts` (то же, что поднимает трей): с версии 0.2 у приложения есть окна
 * доски, Ганта, холстов и скрытое служебное окно холста, и «первое окно из списка»
 * поднимало не то (найдено e2e 27.3.1, 2026-12-02). */
let raiseWindow: () => void = () => {}

export function installNotifications(raiseMainWindow: () => void): void {
  app.setAppUserModelId(APP_USER_MODEL_ID)
  raiseWindow = raiseMainWindow
}

function broadcast(channel: string, payload: unknown): void {
  for (const window of BrowserWindow.getAllWindows()) {
    if (!window.isDestroyed()) window.webContents.send(channel, payload)
  }
}

/** Может ли система показывать уведомления вообще (v1.0.3, задача T123: их
 * хранилище спрашивает это раз на окно). */
export function nativeNotificationsSupported(): boolean {
  return Notification.isSupported()
}

/** Показывает уведомление. `false` — показать было нечего или система
 * уведомления не поддерживает; их вызывающая сторона читает это как «не
 * показали», а не как ошибку. */
export function showNativeNotification(request: unknown): boolean {
  if (!Notification.isSupported()) return false

  const plan = planNotification(request as NotifyRequest | undefined)
  if (!plan) return false

  const notification = new Notification({
    title: plan.title,
    body: plan.body,
    silent: plan.silent,
    actions: plan.actions.map((action) => ({ type: 'button' as const, text: action.text }))
  })

  /** Задача 3D.9 — второй путь щелчка, для уведомлений БЕЗ сессии.
   *
   * Их плагин показывает уведомление не про сессию, а про себя: «бот ответил»,
   * «группа собралась». Такому уведомлению некуда прыгать по `sessionId` —
   * вместо этого рендерер держит колбэк под рукояткой `notifyId` и ждёт её
   * обратно каналом `notification-activate`.
   *
   * ПОЧЕМУ РЯДОМ С НАШИМ ПУТЁМ, А НЕ ВМЕСТО. Наши уведомления о завершении
   * работы агента ходят по `notification:focus-session` и продолжают ходить:
   * два канала не спорят, потому что не пересекаются по данным — у нашего
   * непустой `sessionId`, у плагинного непустой `notifyId`. Уведомление без
   * обоих (а такие есть) не поднимает ни одного пути, и это правильно: слать
   * пустую активацию значит будить приёмник ради `undefined`. */
  const activate = (actionId: string): void => {
    if (plan.notifyId === '' && plan.activate === '') return

    broadcast('notification-activate', {
      ...(actionId === '' ? {} : { actionId }),
      ...(plan.activate === '' ? {} : { activate: plan.activate }),
      ...(plan.notifyId === '' ? {} : { notifyId: plan.notifyId }),
      ...(plan.tag === '' ? {} : { tag: plan.tag })
    })
  }

  notification.on('click', () => {
    raiseWindow()
    if (plan.sessionId !== '') broadcast('notification:focus-session', plan.sessionId)
    activate('')
  })

  // macOS. См. «ПРО КНОПКИ В ТОСТЕ» в шапке.
  notification.on('action', (_event, index) => {
    const action = plan.actions[index]
    if (!action) return
    raiseWindow()
    broadcast('notification:action', {
      actionId: action.id,
      ...(plan.sessionId === '' ? {} : { sessionId: plan.sessionId })
    })
    activate(action.id)
  })

  // Тост может не показаться по причинам вне приложения (политика системы,
  // «не беспокоить», отсутствующий ярлык). Молча — значит невоспроизводимо,
  // поэтому причина уходит в журнал (задача 3.29).
  notification.on('failed', (_event, error) => {
    console.error('aecpilot: OS notification failed', error)
  })

  notification.show()
  return true
}
