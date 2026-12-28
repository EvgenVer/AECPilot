// Английский каталог интерфейса — их строки без их имени (требование владельца
// 2026-08-20; механика — `debrand.ts`).
//
// Ручные замены ниже — те места, где механическая подстановка сочинила бы
// неправду: путь на диске, команда терминала, адрес установщика, переменная
// окружения их сборки. Каждая переписана так, чтобы говорить правду о НАШЕМ
// продукте либо не называть частность вовсе.

import { en as donorEn } from '../../donor/i18n/en'
import type { Translations } from '../../donor/i18n/types'

import { debrandTranslations } from './debrand'

export const EN_OVERRIDES: Record<string, string> = {
  // Путь `~/.hermes/config.yaml` в нашей сборке неверен и без переименования:
  // профиль ядра лежит в каталоге приложения. Диалог подтверждения — экран, до
  // которого человек доходит, поэтому строка переписана, а не подставлена.
  'assistant.approval.alwaysDescription':
    'This adds the pattern to the permanent allowlist, so commands like this are not asked about again — in this session or any later one.',

  // Команда их CLI. У нас восстановление живёт на экране навыков.
  'skills.skillArchivedMessage': 'Can be restored from the skills screen.',

  // `Is \`hermes gateway\` running?` — их команда; у нас ядро поднимает само
  // приложение.
  'desktop.handoff.timedOut': 'Timed out waiting for the agent core to answer.',

  // Слэш-команда выхода.
  'composer.commandDescs./quit': 'exit the app',

  // Переменные окружения их сборки; у нас таких нет.
  'settings.gateway.envOverrideDesc':
    'A remote address set in the environment overrides the setting below. Clear it to use the saved value.',

  // UR73 (T132): умолчание «выключено» и вопрос о папках-источниках — наши.
  'settings.gateway.userDevice.description':
    'Let this agent, which runs on another machine, run commands, read and edit files, and use apps on this computer. Off by default; each agent has its own setting. An action that names a source folder is shown to you in every mode.',

  // Адрес их установщика — сочинять свой нельзя, а называть чужой незачем.
  'settings.gateway.sshErrNotInstalled':
    'No core was found on that machine. An AECPilot server must be version 0.3 or newer and have been started there at least once. For an agent core installed on its own, set the path to it below.',
  'settings.gateway.sshErrPlatform':
    'The login shell on that machine is not supported: it must be the Windows command prompt, PowerShell or a bash-like shell.',
  'settings.gateway.sshErrUpdateRequired':
    'The core on that machine is too old for this app: update it there.',
  'settings.gateway.sshHermesPathTitle': 'Path to the agent core (optional)',
  'settings.gateway.sshHermesPathDesc':
    'Full path to the core’s binary on the remote host. Blank = auto-detect.',

  // Примеры адресов и идентификаторов.
  'settings.gateway.remoteUrlDesc':
    'Base URL of the remote backend. Path prefixes are supported, for example /agent.',
  'install.remoteUrlPlaceholder': 'https://gateway.example.com/agent',
  'messaging.fieldCopy.MATRIX_USER_ID.placeholder': '@bot:example.org',

  // Их подсказка поиска тем обещает VS Code Marketplace — эта половина поля
  // снята правкой [3] в `appearance-settings.tsx` (HX14).
  'settings.appearance.themeSearchPlaceholder': 'Search your themes…',

  // Их командная строка: у человека с AECPilot её нет.
  'promptNotices.desktopCommands.configFooter': 'Change settings in Settings.',
  'promptNotices.desktopCommands.exportRemote':
    '/export packages an agent from the machine its core runs on, which is not this computer. Run it there.',
  'promptNotices.desktopCommands.importRemote':
    '/import installs an agent on the machine its core runs on, which is not this computer. Run it there.',

  'boot.crashNotice.nextSteps':
    'If this happens again, open the logs: they show what happened. Remove private details before sharing them. This notice sends nothing.',

  'sessionImport.action': 'Continue a Claude Code or Codex chat',

  // Запуск вместе с Windows (T129, UR74): у нас это программа в трее, а не служба ядра.
  'gatewayAutostart.title': 'Start with Windows',
  'gatewayAutostart.tooltip':
    'AECPilot starts at sign-in without a window, with an icon next to the clock, and closing the window hides it there. Routines and bots keep working while the window is closed. To leave completely, choose “Quit AECPilot” in the icon’s menu.',

  // Режимы нового вида (SPEC UR67): второй — «Подробный» (Detailed), для инженера.
  'interfaceMode.hint': 'Changes what is shown, not what the agent can do.',
  'interfaceMode.sessionNote':
    'Set by Simple mode. A change here lasts for this session; switch to Detailed to make it yours.',
  'interfaceMode.simple.description':
    'Sidebar and chat; the technical details stay out of the way.',
  'interfaceMode.advanced.label': 'Detailed',
  'interfaceMode.advanced.description':
    'Everything in view: files, edits, statusbar, tool details and layouts, as you set them.',
  'interfaceMode.actions.switchToAdvanced': 'Switch to Detailed mode',
  'interfaceMode.actions.currentlyAdvanced': 'Currently Detailed'
}

/** Подпись под логотипом пустого чата — убрана совсем (D-181, решение владельца
 *  2026-10-07, задача 3H.23). Их компонент берёт текст из каталога, а без него —
 *  из своего английского `intro-copy.jsonl`; пустая строка в каталоге закрывает
 *  оба пути, и файлы донора не трогаются. `none` покрывает все «нейтральные»
 *  личности, `custom` — любую названную. */
export const NO_INTRO_LINE: Translations['intro'] = { stock: { none: [''] }, custom: () => [''] }

/** T126 (UR69): the Inbox is a destination of a routine; their catalog names only channels. */
const cron: Translations['cron'] = {
  ...donorEn.cron,
  deliveryLabels: { ...donorEn.cron.deliveryLabels, inbox: 'Inbox' }
}

// T128 (UR71): their field has no description, and nothing on the screen says how to lift the
// limit. An emptied field is saved as 0, which the core reads as «no limit».
const settings: Translations['settings'] = {
  ...donorEn.settings,
  fieldLabels: {
    ...donorEn.settings.fieldLabels,
    'display.promptSuggestions': 'Suggest the Next Message',
    'goals.maxTurns': 'Goal Step Limit'
  },
  fieldDescriptions: {
    ...donorEn.settings.fieldDescriptions,
    'delegation.maxIterations':
      'Tool-calling turns a subagent takes before it stops. 250 by default; 0 means no limit.',
    // Owner decision 2026-12-28 (0.4): both differ from the core's own defaults.
    'display.promptSuggestions':
      'After a reply, show a likely next question in the empty message box; Tab inserts it. Each suggestion is one more paid request to the chat model.',
    'goals.maxTurns':
      'How many turns the agent takes towards a goal on its own before it stops and waits for you. Each turn is paid.'
  }
}

export const en = debrandTranslations(
  { ...donorEn, cron, settings, intro: NO_INTRO_LINE },
  EN_OVERRIDES
)
