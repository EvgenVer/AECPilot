// Русские строки экранов донора, которые приехали с ядром v1.1.2 (задача T147) и
// которых нет ни в их собственном `ru`, ни в прежних заливках. Сливается в `ru.ts`
// последним; словарь тот же, что в `ru-fill-1-0.ts`.
import { RU_PLURAL } from '../../donor/i18n/ru_plural'
import type { Translations } from '../../donor/i18n/types'
import type { TranslationOverride } from '../hermes-shared'

/** «Дайте задачу» of the main agent, «Дайте задачу — Инженер КР» of a named one. */
const to = (words: string) => (agent: string) =>
  agent === 'Этот компьютер' || agent === 'AECPilot' ? words : `${words} — ${agent}`
const named = (word: string) => (name?: string) => (name ? `${word}: ${name}` : word)

export const RU_FILL_1_1: TranslationOverride<Translations> = {
  boot: {
    crashNotice: {
      rendererTitle: 'Окно AECPilot перезагрузилось',
      rendererMessage: (reason: string) =>
        `Окно неожиданно остановилось (причина по данным Chromium: ${reason}), и AECPilot загрузил его заново. Чаты, сохранённые до этого, на месте.`,
      killedHint:
        '«killed» значит, что окно завершило что-то снаружи: часто система, которой не хватило памяти, но это может быть и другая программа.',
      uncleanTitle: 'В прошлый раз AECPilot закрылся аварийно',
      uncleanMessage:
        'Прошлый запуск закончился без обычного выхода: сбой, принудительное завершение, нехватка памяти или отключение компьютера. Чаты, сохранённые до этого, на месте; ответ, который ещё писался, может быть неполным.',
      nextSteps:
        'Если это повторится, откройте журнал: по нему видно, что произошло. Перед отправкой удалите из него личные данные. Это сообщение ничего не отправляет.',
      openLogs: 'Открыть журнал',
      getHelp: 'Сообщить о проблеме'
    }
  },
  connectors: { skipRemaining: 'Пропустить остальные' },
  notifications: {
    actions: { undoArchive: 'Отменить' },
    // It follows «Показать» or «Скрыть» on the same button, so it starts small.
    more: (count: number) =>
      `ещё ${count} ${RU_PLURAL(count, 'уведомление', 'уведомления', 'уведомлений')}`
  },
  skills: {
    plugins: {
      updateDesktopHalfFailed: (name: string, reason: string) =>
        `Плагин ${name} обновлён, но его страница в приложении — нет: ${reason}`
    }
  },
  preview: {
    reportExport: {
      formats: { md: 'Текст Markdown (.md)', docx: 'Документ Word (.docx)', pdf: 'Файл PDF (.pdf)' }
    }
  },
  assistant: {
    thread: {
      // Theirs is «Помыслил».
      thought: 'Подумал',
      work: {
        authorized: (name: string) => `Доступ разрешён: ${name}`,
        checkedConnections: 'Подключения проверены',
        checking: 'Проверяем',
        complete: 'Готово',
        connected: named('Подключено'),
        couldNotConnect: named('Не удалось подключить'),
        disabled: (name: string) => `Выключено: ${name}`,
        dispatched: 'Отправлено',
        enabled: (name: string) => `Включено: ${name}`,
        failed: 'Не удалось',
        installed: (name: string) => `Установлено: ${name}`,
        openTask: (goal: string) => `Открыть «${goal}» в новом окне`,
        reconnected: (name: string) => `Подключено снова: ${name}`,
        removed: (name: string) => `Удалено: ${name}`,
        renamed: (name: string) => `Переименовано: ${name}`,
        skipped: named('Пропущено'),
        tasksComplete: (count: number) => `Выполнено задач: ${count}`,
        tasksFinished: (done: number, total: number) => `Выполнено задач: ${done} из ${total}`
      }
    },
    approval: {
      effect: {
        sendsTo: 'Отправит:',
        draftFor: 'Черновик для',
        draftNotSent: 'Сохранится черновиком. Ничего не отправляется.',
        deletesIn: 'Удалит в',
        actsAs: 'От имени',
        accountUnknown:
          'учётной записи, в которую выполнен вход (станет известна при первом обращении)',
        undoable: 'Это можно отменить.',
        notUndoable: 'Это нельзя отменить.',
        recipientsUnread: 'получатели не определены',
        undoUnknown: 'Неизвестно, можно ли это отменить.',
        unread: 'Не определено'
      }
    }
  },
  // Theirs is «Спросите {agent} о чём угодно»: the nominative of a name does not fit there, and
  // our main agent is called «Этот компьютер».
  composer: {
    portalPlaceholders: [
      to('Спросите о чём угодно'),
      to('Дайте задачу'),
      to('Создайте регулярную задачу')
    ]
  }
}
