// `window.hermesDesktop` — the donor's preload bridge, reimplemented over ours.
//
// Their renderer reaches the backend through two globals: their gateway client
// (replaced by `gateway-bridge`) and this one, which carries REST, the backend
// pool and a set of native affordances. Providing it means their vendored files
// keep their own `window.hermesDesktop.…` lines instead of being edited.
//
// The TYPE is theirs — `donor/global.d.ts`, vendored — so their contract stays
// authoritative and tsc keeps using it to check their code. What is ours is the
// IMPLEMENTATION, and it is deliberately partial: everything not in
// `IMPLEMENTED` below rejects by name instead of silently doing nothing. A
// screen that needs one more member is a task that wires it (the explorer's
// file operations at 1.8.17, profiles at 1.8.11), not a reason to fake it here.
//
// Three capabilities are refused on purpose rather than implemented:
//   api({upload}) — multipart upload has no IPC counterpart; attachments go
//     through the donor composer's own paths.
//   git / gitRoot — declared ABSENT (`undefined`), not left unbridged, so their
//     own no-bridge branches run instead of a proxy that answers "yes" to every
//     capability probe (SPEC HX6, task 3.3).
//   themes — the VS Code Marketplace import, absent for the same reason under
//     SPEC HX14 (task 3.26).
//
// And one answers without granting anything: `getConnection` hands back a
// descriptor that names the IPC bridge and carries no credential, because the
// gateway's real URL and token are exactly what SPEC C9 keeps out of the
// renderer. Callers must therefore not read that descriptor as "a socket can be
// opened to this" — `donor/lib/voice-playback.ts` did, and its speech stream
// went from "unavailable, fall back" to "throws" (task 3.7a).

import { requestMicrophone } from '../aec/dictation/store'
import {
  channelBeingEnabled,
  isPlatformListing,
  shortlistPlatforms
} from '../aec/channels-disclosure/disclosure-pure'
import { askChannelConsent, rememberPlatformNames } from '../aec/channels-disclosure/store'
import {
  installBeingRequested,
  mcpPutRequest,
  mcpServersBeingInstalled
} from '../aec/install-consent/install-consent-pure'
import { askInstallConsent } from '../aec/install-consent/store'
import { askWebhookConsent } from '../aec/webhook-consent/store'
import { cronWriteKind } from '../aec/cron-tick-notice/cron-tick-notice-pure'
import { cronContinuityEnabled } from '../aec/cron-continuity/store'
import { withContinuity } from '../aec/cron-continuity/continuity-pure'
import { withInboxDelivery, withInboxTarget } from '../aec/cron-inbox/inbox-delivery'

import { noticePreviewLeftSandbox } from '../aec/preview-export/left-sandbox-notice'
import { isLocalFileTarget, openLocalFile } from '../aec/viewers/open-local-file'
import { MAX_ATTACHMENT_BYTES } from '../../../shared/attachment-limits'
import { isDesktopFsRemoteMode } from '../donor/lib/desktop-fs'
import { localPreviewTarget } from '../donor/lib/local-preview'
import type { PreviewTarget } from '../donor/store/preview'

import { gatewayBridge } from './gateway-bridge'
import { aecT } from './i18n/aec-translate'

type HermesDesktop = Window['hermesDesktop']

/** Наша настройка подключения в их форме (задача 3.12). Полей облака у нас нет
 * (SPEC HX3) — они отдаются пустыми, а не выдумываются: их экран читает `mode`
 * и рисует ту вкладку, которая нужна. */
function asDonorConnection(view: import('../../../shared/ipc').ConnectionView): unknown {
  // Задача T35 (SPEC N16): профиль — поле подключения, а не константа. Их код
  // передаёт его в вызовы ядра (`desktopFsProfile`, создание сессий); пусто — их же
  // ветка «профиль запуска», как было до T35.
  const profile =
    view.mode === 'remote' ? view.remoteProfile : view.mode === 'ssh' ? view.sshRemoteProfile : ''
  return {
    ...view,
    profile: profile === '' ? null : profile,
    remoteOauthConnected: false,
    cloudOrg: ''
  }
}

/** Их запрос — в наш. Облако читается как локальный режим: это честнее, чем
 * принять `cloud` и подключиться неизвестно куда. */
function toOurInput(
  payload: DonorConnectionInput
): import('../../../shared/ipc').ConnectionInputView {
  const optional = [
    'remoteUrl',
    'remoteToken',
    'allowPlainTextToken',
    'remoteProfile',
    'sshHost',
    'sshUser',
    'sshPort',
    'sshKeyPath',
    'sshRemoteHermesPath',
    'sshRemoteProfile'
  ] as const

  const input: import('../../../shared/ipc').ConnectionInputView = {
    mode: payload.mode === 'remote' || payload.mode === 'ssh' ? payload.mode : 'local'
  }

  // Поле, которого в запросе не было, не должно появиться в нём пустым: у
  // токена пустая строка значит «не менял», и разница между «не прислал» и
  // «прислал пустое» здесь существенная.
  for (const key of optional) {
    if (payload[key] !== undefined) Object.assign(input, { [key]: payload[key] })
  }

  return input
}

interface DonorConnectionInput {
  mode?: string
  remoteUrl?: string
  remoteToken?: string
  allowPlainTextToken?: boolean
  remoteProfile?: string
  sshHost?: string
  sshUser?: string
  sshPort?: number | null
  sshKeyPath?: string
  sshRemoteHermesPath?: string
  sshRemoteProfile?: string
}

/**
 * Живое подключение в их форме (задача 3.13b).
 *
 * ЭТО САМЫЙ ВАЖНЫЙ ОТВЕТ ШИМА. Их код спрашивает `mode` в 42 местах, и по нему
 * решает, ЧЬИ файлы показывать: этой машины или той, где работает ядро.
 * Пока мы отвечали «local» всегда, приложение при удалённом ядре показывало бы
 * ЧУЖИЕ файлы — свои собственные, местные, выглядя при этом исправным. Это
 * худший вид неправды: не отказ, а уверенный неверный ответ.
 *
 * Токена здесь по-прежнему нет (SPEC C9), и сокет по-прежнему не отсюда:
 * `wsUrl` — заглушка, которую наш мост перехватывает. Их `authMode: 'token'`
 * оставлен нарочно: при `oauth` их код полез бы обновлять билет через член,
 * которого у нас нет, и падал бы на старте.
 *
 * `connectionId` — ТОТ ЖЕ УРОК, ЧТО И `mode`, второй раз (задача 3.B1в).
 * В 0.20.5 у них появился реестр нескольких ядер, и `$activeConnectionId`
 * читает это поле. Пустое поле даёт `null` — значение стабильное, то есть
 * эффекты, у которых оно стоит в зависимостях (обновление списка сессий в
 * боковой панели, фоновая синхронизация), при смене ядра НЕ СРАБОТАЮТ. Опять
 * не отказ, а тихая неправда: переключились на серверное ядро, а список сессий
 * остался от прежнего. Подключение у нас одно за раз (SPEC O10), но
 * идентификатор обязан меняться, когда меняется цель, и переживать перезапуск —
 * поэтому он выводится из самой цели, а не выдаётся случайным.
 */
function runtimeConnection(
  view: import('../../../shared/ipc').ConnectionView | null,
  profile: null | string
): unknown {
  const base = {
    authMode: 'token' as const,
    profile,
    // SPEC C9: пусто и всегда будет пусто — токен живёт в главном процессе.
    token: '',
    // Сокет открывает main; их `connect()` у нас пустышка (см. gateway-bridge).
    // `native_dial` (задача T53.2, решение 0017): main на едином шлюзе ядра, и их
    // `HermesGateway` переходит на канонический протокол поверх нашего моста —
    // так же, как у них на прямом сокете. Адрес по-прежнему никто не набирает.
    wsUrl: view?.coreWire === 'canonical' ? 'ws://ipc/api/ws?native_dial=main' : 'ws://ipc/api/ws'
  }

  if (!view || view.mode === 'local') {
    return { ...base, baseUrl: 'ipc://main', connectionId: 'local', mode: 'local' }
  }

  if (view.mode === 'ssh') {
    // `remoteIdentity` — то, чем они различают ssh-подключения в ключах кэша.
    // Адрес туннеля для этого не годится: порт у него каждый раз новый, и кэш
    // рассыпался бы на каждое подключение.
    const identity = view.sshUser === '' ? view.sshHost : `${view.sshUser}@${view.sshHost}`
    return {
      ...base,
      baseUrl: `ssh://${identity}`,
      connectionId: `ssh:${identity}`,
      mode: 'remote',
      remoteKind: 'ssh',
      remoteHost: view.sshHost,
      remoteIdentity: identity
    }
  }

  return {
    ...base,
    baseUrl: view.remoteUrl,
    // Полный адрес, а не только имя машины: два ядра на одной машине различаются
    // портом, и по имени они слились бы в одно подключение.
    connectionId: `url:${view.remoteUrl}`,
    mode: 'remote',
    remoteKind: 'url',
    remoteHost: hostOf(view.remoteUrl)
  }
}

/** Имя машины из адреса — для строки состояния. Разбор без исключений: адрес
 * уже проверен главным процессом, но строка состояния не то место, где стоит
 * падать. */
function hostOf(url: string): string {
  try {
    return new URL(url).host
  } catch {
    return url
  }
}

/** Отказ подключения в том виде, в каком его читает их экран: он ищет поле
 * `sshError` на брошенном значении и по нему выбирает объяснение — «настройте
 * вход по ключу», «ключ хоста изменился», «ядра там нет». Обычный `Error`
 * заменил бы все шесть советов одним «не получилось». */
function connectionFailure(message: string | undefined, sshError: string | undefined): Error {
  const error = new Error(message ?? aecT('shim.settingNotApplied'))
  if (sshError !== undefined) Object.assign(error, { sshError })
  return error
}

/** Картинка по адресу `blob:` этого окна → PNG в `data:` для главного процесса.
 *
 * ПОЧЕМУ ЧЕРЕЗ `<img>` И CANVAS, А НЕ `fetch`. `fetch(blob:)` подчиняется
 * `connect-src`, а он в CSP окна (`index.html`) — `'self'`: чтение отказывает.
 * Картинке `blob:` открыт `img-src` (D-43), поэтому она декодируется тем же
 * путём, каким окно её уже показывает, и снимается в PNG. CSP не ослабляется;
 * цена — исходный формат: сохраняется PNG с теми же пикселями (у вложения в
 * лупе и так перекодированная миниатюра). */
async function blobUrlToDataUrl(url: string): Promise<string> {
  const image = new Image()
  image.src = url
  try {
    await image.decode()
  } catch {
    throw new Error(aecT('shim.imageReleased'))
  }
  const canvas = document.createElement('canvas')
  canvas.width = image.naturalWidth
  canvas.height = image.naturalHeight
  const context = canvas.getContext('2d')
  if (!context) throw new Error(aecT('shim.imageNoCanvas'))
  context.drawImage(image, 0, 0)
  return canvas.toDataURL('image/png')
}

const REST_METHODS = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE']

/** Путь без запроса и хвостовых косых — чтобы сравнивать с маршрутом. */
function restPath(path: string): string {
  return path.split('?')[0].replace(/\/+$/, '')
}

/** Сохранение всей записи MCP через наш гейт (D-101).
 *
 * Прежняя запись читается у ядра тем же мостом: сравнивать надо с тем, что
 * ДЕЙСТВИТЕЛЬНО стоит, а не с тем, что редактор считает исходным — черновик
 * мог разойтись с ядром (каталожная установка, правка из другого окна). Если
 * прочитать не удалось, спрашивается обо всех серверах записи: лучше лишний
 * вопрос, чем запуск процесса молча. */
async function askMcpPutConsent<T>(request: {
  path: string
  body?: unknown
  timeoutMs?: number
}): Promise<T> {
  const next = (request.body as { servers?: Record<string, Record<string, unknown>> } | undefined)
    ?.servers
  let previous: Record<string, Record<string, unknown>> | undefined

  try {
    const current = await gatewayBridge().rest<{
      servers?: { name?: string; command?: string; url?: string; args?: string[] }[]
    }>('/api/mcp/servers')
    previous = Object.fromEntries(
      (current.servers ?? [])
        .filter((server) => typeof server.name === 'string')
        .map((server) => [server.name as string, serverEntryOf(server, next?.[server.name!])])
    )
  } catch {
    previous = undefined
  }

  const changed = mcpServersBeingInstalled(previous, next)
  const question = mcpPutRequest(changed)

  if (!question) {
    return gatewayBridge().rest<T>(request.path, {
      method: 'PUT',
      ...(request.body === undefined ? {} : { body: request.body }),
      ...(request.timeoutMs === undefined ? {} : { timeoutMs: request.timeoutMs })
    })
  }

  if (!(await askInstallConsent(question))) throw new Error(installDeclined())

  return gatewayBridge().rest<T>(request.path, {
    method: 'PUT',
    ...(request.body === undefined ? {} : { body: request.body }),
    ...(request.timeoutMs === undefined ? {} : { timeoutMs: request.timeoutMs })
  })
}

/** Запись сервера, как её видит сравнение, из ответа ядра.
 *
 * Значения переменных окружения ядро отдаёт ЗАТЁРТЫМИ (`sk-p...c3sA`), поэтому
 * сравнивать их с настоящими нельзя — иначе каждое сохранение выглядело бы
 * сменой ключа. Берутся имена: сервер, которому добавили переменную, — это
 * изменение; сервер, у которого значение той же переменной поменяли в
 * редакторе, — нет. Полный разбор в `install-consent-pure.ts`. */
function serverEntryOf(
  server: { command?: string; url?: string; args?: string[]; env?: Record<string, unknown> },
  draft: Record<string, unknown> | undefined
): Record<string, unknown> {
  const draftEnv =
    draft && typeof draft.env === 'object' && draft.env !== null
      ? (draft.env as Record<string, unknown>)
      : {}
  const keys = Object.keys(server.env ?? {})

  return {
    ...(server.command === undefined ? {} : { command: server.command }),
    ...(server.url === undefined || server.url === null ? {} : { url: server.url }),
    ...(server.args === undefined ? {} : { args: server.args }),
    env: Object.fromEntries(keys.map((key) => [key, draftEnv[key] ?? null]))
  }
}

/** Shown by their own error toast when someone reads the list and backs out.
 * A sentence, not a code: it is the whole feedback the person gets. */
export const channelEnableDeclined = (): string => aecT('shim.declinedChannel')

/** То же для установки (задача 3.8): их код ловит эту ошибку и показывает её
 * текст, поэтому отказ обязан читаться как решение человека, а не как сбой. */
export const installDeclined = (): string => aecT('shim.declinedInstall')

/** Задача 3F.D4 (D-105): отказ от включения приёмника вебхуков. Их экран ловит
 * ошибку и показывает её текст в своём уведомлении. */
export const webhooksEnableDeclined = (): string => aecT('shim.declinedWebhooks')

/** The members our main process actually serves today. Typed loosely on
 * purpose: their contract is wide and precise (90-odd members), ours is a
 * hand-picked subset, and pretending the subset satisfies the whole interface
 * would need a cast per member instead of the one at the proxy below. */
const IMPLEMENTED: Record<string, unknown> = {
  api<T>(request: {
    path: string
    method?: string
    body?: unknown
    upload?: unknown
    timeoutMs?: number
  }): Promise<T> {
    if (request.upload) {
      return Promise.reject(new Error('hermesDesktop.api: uploads are not bridged'))
    }

    const method = (request.method ?? 'GET').toUpperCase()
    if (!REST_METHODS.includes(method)) {
      return Promise.reject(new Error(`hermesDesktop.api: unsupported method ${method}`))
    }

    // Task 3.10 (AC10): opening an external channel is the one call here that
    // hands data OUT of this machine, and their screen flips it on the switch.
    // The list of consequences is shown first, and a refusal is an error their
    // screen already knows how to display — it catches, notifies, and re-reads
    // the platform, so the switch goes back on its own.
    const platform = channelBeingEnabled(request)
    if (platform) {
      return askChannelConsent(platform).then((allowed) =>
        allowed
          ? gatewayBridge().rest<T>(request.path, {
              method: method as 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE',
              ...(request.body === undefined ? {} : { body: request.body }),
              ...(request.timeoutMs === undefined ? {} : { timeoutMs: request.timeoutMs })
            })
          : Promise.reject(new Error(channelEnableDeclined()))
      )
    }

    // Задача 3.8 (SPEC UR23). Установка — это либо инструкции, которым агент
    // будет следовать в чужом проекте, либо процесс, который запустится на этой
    // машине. У донора это один щелчок по карточке во встроенном хабе, без
    // описания и без подтверждения. Здесь стоит наш гейт: что ставится, из
    // какого источника и какие инструменты просит — до, а не после.
    //
    // Перехват в мосте, а не в их экране, по той же причине, что и у согласия
    // на канал: правка вендорного файла умерла бы при следующем переносе, а мост
    // переживёт его и покроет любую их будущую поверхность установки.
    // Установку, начатую агентом, наш гейт не переспрашивает (решение владельца
    // 2026-08-21: человек в этот момент отвечает на их карточку об этой же
    // установке). С ядра 0.21.5 это держится само: их карточка отвечает
    // `connection.respond`, и сервер ставит ядро, а не REST через этот мост —
    // поэтому отдельный признак «установка идёт из карточки» снят (3.B6в).
    const install = installBeingRequested(request)
    if (install) {
      return askInstallConsent(install).then((allowed) =>
        allowed
          ? gatewayBridge().rest<T>(request.path, {
              method: method as 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE',
              ...(request.body === undefined ? {} : { body: request.body }),
              ...(request.timeoutMs === undefined ? {} : { timeoutMs: request.timeoutMs })
            })
          : Promise.reject(new Error(installDeclined()))
      )
    }

    // Задача 3F.D4 (D-105). Включение приёмника вебхуков перезапускает ядро,
    // и живой разговор обрывается. У донора это одна кнопка без слова о цене;
    // цена называется до нажатия, а без согласия запрос не уходит.
    if (method === 'POST' && restPath(request.path).endsWith('/api/webhooks/enable')) {
      return askWebhookConsent().then((allowed) =>
        allowed
          ? gatewayBridge().rest<T>(request.path, {
              method: 'POST',
              ...(request.body === undefined ? {} : { body: request.body }),
              ...(request.timeoutMs === undefined ? {} : { timeoutMs: request.timeoutMs })
            })
          : Promise.reject(new Error(webhooksEnableDeclined()))
      )
    }

    // D-101 (задача 3F.8). Тот же гейт для установки РУКАМИ. Их экран MCP —
    // редактор всего `mcp.json`: «Новый сервер» правит текст, «Сохранить» шлёт
    // PUT со всей записью сразу. Поэтому POST выше ловил только те установки,
    // которые начинает агент, а человек, добавивший сервер сам, запускал
    // процесс на своей машине без единого вопроса. Спрашивается о том, что
    // появилось или изменилось, — прежняя запись берётся у ядра.
    if (method === 'PUT' && restPath(request.path) === '/api/mcp/servers') {
      return askMcpPutConsent<T>(request)
    }

    const cronWrite = cronWriteKind({ method, path: request.path })

    // Task 3.5а (UR18). Continuity is a field on the job (`context_from`) that
    // their editor never writes — it is not on their screen at all. Our switch
    // is one for all jobs (owner decision), so the value is stamped here, on
    // the create their screen already makes, rather than in a form field we are
    // not allowed to add to a vendored file. An existing `context_from` is left
    // alone: a job chained to ANOTHER job is not this switch's business.
    // T126 (UR69): a new routine without a destination reports to the Inbox.
    const body =
      cronWrite === 'create'
        ? withInboxDelivery(request.path, withContinuity(request.body, cronContinuityEnabled()))
        : request.body

    const answer = gatewayBridge().rest<T>(request.path, {
      method: method as 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE',
      ...(body === undefined ? {} : { body }),
      ...(request.timeoutMs === undefined ? {} : { timeoutMs: request.timeoutMs })
    })

    // Задача 3.11 (решение владельца 2026-08-22). Ядро знает 33 канала;
    // показываем те, за которые отвечаем. Фильтр стоит здесь, а не в их экране,
    // по той же причине, что и оба гейта выше: правка вендорного файла умерла бы
    // при следующем переносе. Уже ВКЛЮЧЁННЫЙ канал не прячется никогда — иначе
    // у человека пропал бы выключатель от того, что прямо сейчас работает.
    if (method === 'GET' && restPath(request.path).endsWith('/api/cron/delivery-targets')) {
      return answer.then((value) => withInboxTarget(value) as T)
    }
    return isPlatformListing(request)
      ? answer.then((value) => {
          rememberPlatformNames(value)
          return shortlistPlatforms(value) as T
        })
      : answer
  },

  // Task 3.3 (SPEC HX6). There is no git in this product: no branches, no
  // worktrees, no commits — and the vault is deliberately not a repository
  // (docs/plan-details.md §«Проектные скилы»). Their code MODELS that: `desktopGit()` is typed
  // `GitBridge | undefined` and every caller guards it (`if (!desktopGit()
  // ?.repoStatus) return false`, `if (!review?.prList) return`, `if (!status)
  // return null`). So the honest answer is the absent member their contract
  // already has a branch for.
  //
  // Leaving it unbridged was NOT the same thing and was actively worse: the
  // stand-in below is a callable PROXY, so `Boolean(desktopGit()?.review
  // ?.prList)` read as `true` and every capability probe answered "yes, this
  // machine has git" — the session filter grew a pull-request section
  // (`sidebar/filter-menu.tsx`), and the review pane declared the working tree
  // CLEAN (`store/review.ts` swallows the rejection into an empty file list)
  // for a vault that has no repository at all. A lie in the one direction a
  // person cannot check.
  git: undefined,

  // ЗАЯВЛЕНИЕ ОТСУТСТВИЯ, а не проброс — то же решение, что у `git`, для десяти
  // членов, которым заглушка НЕ УМЕЕТ ответить честно (находка D-41, гейт
  // `donor-members.test.ts`).
  //
  // Заглушка отдаёт вызываемый ПРОКСИ. Там, где их контракт обещает промис, это
  // честно: вызов отклоняется с именем члена. Там, где он обещает булево, строку
  // или объект-раздел, — это ложь, и ложь в ту сторону, которую человек проверить
  // не может: интерфейс возможности, которой нет.
  //
  // Замерено 2026-08-24, по одному живому месту на каждый:
  //   `Boolean(window.hermesDesktop?.terminal)` — `providers-settings.tsx:43`,
  //   решает, предлагать ли «запустить в терминале»; с прокси отвечало «да».
  //   `if (window.hermesDesktop?.dataUrlReadMax)` — `store/data-url-read-max.ts:74`.
  //   `typeof …quickEntry?.getSettings === 'function'` — `store/quick-entry.ts:69`;
  //   прокси функции проходит и такую проверку.
  //   `getPathForFile(file)` — `use-composer-actions.ts:670`: их код проверяет
  //   член на истинность и зовёт, а прокси возвращает ОБЪЕКТ там, где ждут путь
  //   строкой. Дальше он же уходит в `filePath` и в чтение файла. Это тот самый
  //   подвид, ради которого находка и заведена: не отказ, а молчаливый мусор.
  //   Перетаскивание у нас идёт БАЙТАМИ (`saveImageBuffer`/`readFileDataUrl`,
  //   задача 4D-15), а нативный путь — их запасной путь «для старых оболочек»;
  //   его честный ответ здесь — «нет».
  //   Замечание владельца 2026-12-21: «нет» остаётся и после того, как обычный
  //   файл стали прикладывать перетаскиванием. Путь отдаёт `stageFileForAttach`
  //   ниже — тот же, что дал бы этот член, и вложение идёт тем же
  //   `file.attach`. Но там решаем мы: при ядре на другой машине вместо пути —
  //   копия байтов, а этот член их код зовёт и там, где путь ушёл бы на
  //   чужую машину как есть (их перетаскивание в терминал, строка
  //   `terminal-drop.ts`).
  //
  // Отсутствие их код обрабатывает ПО ПОСТРОЕНИЮ: до всех этих членов он ходит
  // через `window.hermesDesktop?.…`, а `hermesDesktop` в их контракте
  // необязателен — значит tsc уже заставил их написать ветку на `undefined`, и
  // именно она теперь и выполняется.
  //
  // У `glassSupported`/`translucencySupported` наблюдаемое поведение не меняется
  // (их проверка `typeof … === 'boolean'` и с прокси давала false) — но давала
  // случайно, а теперь по объявлению.
  // `cloud` — их облако (SPEC HX3). Открылся задачей 3E.28, когда гвард
  // научился видеть вызовы через псевдоним: `gateway-settings.tsx` и
  // `boot-failure-overlay.tsx` спрашивают `desktop?.cloud` и по истинному
  // прокси рисуют поиск облачных подключений организации, которого у нас нет.
  // Тот же подвид, ради которого заведена находка D-41, только прятался за
  // переменной.
  cloud: undefined,
  connections: undefined,
  dataUrlReadMax: undefined,
  getPathForFile: undefined,
  glassSupported: undefined,
  quickEntry: undefined,
  // Their «default directory of new chats» is the open project's folder (task T125, UR46):
  // the draft is shown in its project before the first message. There is nothing to pick,
  // so the settings row that writes it is not registered.
  settings: {
    async getDefaultProjectDir() {
      const dir = (await window.aecpilot.getCurrentProject())?.vaultPath ?? null
      return { defaultLabel: '', dir, resolvedCwd: dir ?? '' }
    },
    pickDefaultProjectDir: () => Promise.resolve({ canceled: true, dir: null }),
    setDefaultProjectDir: () => Promise.reject(new Error('the open project is the default folder'))
  },
  translucencySupported: undefined,
  uninstall: undefined,
  updates: undefined,

  // Same decision, the other member: `gitRoot` is "which repository is this
  // path in", asked by their file tree to apply .gitignore
  // (`right-sidebar/files/ipc.ts`). Their own line is `desktop.gitRoot ?
  // desktop.gitRoot(path) : null` — so absence is a supported answer and the
  // tree simply hides nothing, while the proxy passed the check and then
  // rejected inside an `await` nobody catches.
  gitRoot: undefined,

  // Task T109 (owner 2026-11-30, PRODUCT UR23): a plugin from the catalog. Their install
  // dialog takes `probePluginRepo` when it is present — Electron reads the repository
  // with its own Git — and otherwise asks the core (`plugins.manage inspect`), the way
  // their browser-hosted app does. The proxy passed the presence check and rejected, so
  // the dialog never saw what the repository holds and «Установить» silently did nothing.
  // `installDesktopPlugin` is their window's half of a plugin (their loader, PRODUCT
  // HX5); absent, `desktopInstallSupported()` says no and the dialog skips that half
  // and says so, while the core installs the agent half.
  installDesktopPlugin: undefined,
  probePluginRepo: undefined,

  // Task T111 (debt from T109): every member their code checks for presence is either
  // bridged or declared absent here, never left to the proxy — the gate
  // `donor-members.test.ts` holds it. Absent, each of these runs the branch the donor wrote
  // for a host without it (their browser-hosted app):
  //   readFileDataUrlForAttach — falls back to `readFileDataUrl` (remote uploads only);
  //   desktopPluginsRoot, readPluginSource, watchDirectory, reconcileDesktopPlugins,
  //   removeDesktopPlugin — their desktop-plugin loader (PRODUCT HX5): reads through
  //   `readFileText`, polls, skips the reconcile, says «delete the folder by hand»;
  //   repairBootstrap, onBootstrapEvent, continueBootstrapLocal — their core installer,
  //   which we do not take (the core is ours, stage 1): their own «unavailable» text;
  //   renamePath, trashPath — owner 2026-09-09 (D-79): not given; their «not available»;
  //   fetchLinkTitle — no title fetch: rendering a link does not contact its site.
  readFileDataUrlForAttach: undefined,
  desktopPluginsRoot: undefined,
  readPluginSource: undefined,
  watchDirectory: undefined,
  reconcileDesktopPlugins: undefined,
  removeDesktopPlugin: undefined,
  repairBootstrap: undefined,
  onBootstrapEvent: undefined,
  continueBootstrapLocal: undefined,
  renamePath: undefined,
  trashPath: undefined,
  fetchLinkTitle: undefined,

  // Task T111: «is this saved working folder still usable here». Absent, their workspace
  // seed returns early and skips its remote branch, which clears a local folder left over
  // after a switch to a remote server (their #114306). This is their own answer for a host
  // that cannot check a path (`lib/browser-bridge-stubs.ts` upstream): the folder as given,
  // not sanitized. The folder of a new session is still set by the main process
  // (`applyProjectCwd`).
  sanitizeWorkspaceCwd(cwd?: null | string): Promise<{ cwd: string; sanitized: boolean }> {
    return Promise.resolve({ cwd: cwd || '', sanitized: false })
  },

  // Task T111: their clipboard write goes through the main process, which writes even when
  // the document has lost focus (a menu in a portal) — `navigator.clipboard` refuses there.
  // «Копировать путь» in their file tree calls only this member and always failed.
  writeClipboard(text: string): Promise<boolean> {
    return window.aecpilot.writeClipboardText(text)
  },

  // ── Приехало с пином 0.20.6 (задача 3.B2) ────────────────────────────────
  //
  // Пять членов, которые их код зовёт впервые в этой версии. Все объявлены
  // ОТСУТСТВУЮЩИМИ, а не оставлены заглушке, и у каждого своя причина — общего
  // «это не наша поверхность» мало, потому что цена вранья у них разная.
  //
  // `logsRoot` — их карточка ошибки показывает кнопку «открыть логи» по одному
  // лишь НАЛИЧИЮ члена (`window.hermesDesktop?.logsRoot && <button…>`), а сам
  // путь потом открывает через `openDir`, а наш `openDir` (T159) показывает только
  // папки проекта и источников: кнопка появилась бы и отказывала. Журнал приложения у нас есть — он
  // открывается своей поверхностью (задача 3.29), а не их кнопкой.
  logsRoot: undefined,
  // `getProfileRoutes` — маршруты профилей их реестра ядер. Их же строка —
  // `if (!getProfileRoutes) return false`, то есть отсутствие для них законный
  // ответ «маршрут не зарегистрирован». Подключение у нас одно за раз (решение
  // владельца 2026-08-23), реестра маршрутов нет.
  getProfileRoutes: undefined,
  // ── Приехало с переносом их плагина специалистов (задача 3D.2) ───────────
  //
  // `mcpOauth` — слушатель обратного вызова OAuth В ГЛАВНОМ ПРОЦЕССЕ
  // (`listen` / `wait` / `cancel`). Объявлен ОТСУТСТВУЮЩИМ, и это временно, а
  // не решение: их `mcp-setup.tsx` щупает член и без него откатывается на
  // «слушатель на стороне шлюза», который работает ТОЛЬКО когда шлюз на этой же
  // машине. Их же строка: против удалённого бэкенда локальный слушатель — «the
  // only working flow», потому что 127.0.0.1 шлюза живёт на ДРУГОЙ машине и
  // браузеру отсюда недостижим.
  //
  // Удалённый режим у нас есть (UR20, задача 3.12), значит для него подключение
  // MCP-сервера с OAuth сейчас не завершается. Это исправление моего замера
  // 3.B3к, который мерил только локальное ядро, — см. задачу 3.B3к-2.
  // Заглушке достаться не может ни при каком решении: контракт обещает объект с
  // тремя функциями, а прокси отдал бы истинный объект и увёл поток в тупик
  // молча (находка D-41).
  mcpOauth: undefined,
  // `setActiveConnectionRoute` объявлен у них `=> void` — тот же D-42, что и
  // выше, и потому не может достаться заглушке ни при каком решении о
  // поверхности.
  setActiveConnectionRoute: undefined,
  // `getConnectionFor` / `getGatewayWsUrlFor` — «дай дескриптор бэкенда для
  // пары (соединение, профиль)» их РЕЕСТРА ядер. В 0.20.6 через них пошла
  // обычная работа: `store/gateway` открывает ими вторичные сокеты, `api/plugins`
  // резолвит источник, — и заглушка ломала отправку сообщения целиком
  // («getConnectionFor is not bridged», e2e задачи 3.B2).
  //
  // Отсутствие — их же предусмотренная ветка: «getConnectionFor bridge is
  // optional (older Desktop mains); without it the …», и обе площадки зовут
  // член только после проверки наличия, иначе уходя на `getConnection`.
  // Подключение у нас одно за раз (решение владельца 2026-08-23), так что
  // старый путь отвечает на тот же вопрос.
  //
  // D-133: `getConnectionFor` теперь отдан — но только для `local`, и ровно так,
  // как велит их контракт («empty/local connectionId delegates to the legacy
  // getConnection path»). Строки специалистов несут маршрут `local` (член
  // `getAgentRoster` ниже), а их маршрутизатор с таким маршрутом без этого
  // члена отказывает («cannot dial registry connections»). Чужой connectionId —
  // отказ: реестра подключений у нас нет.
  getConnectionFor(payload: {
    connectionId?: null | string
    profile?: null | string
  }): Promise<unknown> {
    const id = String(payload?.connectionId ?? '').trim()
    if (id && id !== 'local') return Promise.reject(new Error(aecT('shim.connectionUnknown', id)))
    return (IMPLEMENTED.getConnection as (profile: null | string) => Promise<unknown>)(
      payload?.profile ?? null
    )
  },
  getGatewayWsUrlFor: undefined,

  // ── Приехало с пином 0.21.2 (задача 3.B4, решения владельца 2026-09-14) ──
  //
  // `guestOnboardingEnabled`, `introReveal`, `chatOnboarding` — их первый
  // запуск: 3D-заставка и онбординг-чат (SPEC HX26, не берём). Их же главный
  // процесс отдаёт флаг истинным только за переменной окружения
  // `HERMES_GUEST_ONBOARDING=1`, то есть «выключено» — их собственное
  // состояние по умолчанию, и весь чат стоит за `isOnboardingEnabled()`.
  // Объявлены ОТСУТСТВУЮЩИМИ, а не оставлены заглушке: флаг — булево, два
  // других — разделы, и на всех трёх истинный прокси соврал бы «есть».
  guestOnboardingEnabled: undefined,
  introReveal: undefined,
  chatOnboarding: undefined,
  // ── Приехало с ядром v1.0.3 (задача T123). Члены не-промисы, на форме которых
  // заглушка соврала бы «есть»; у каждого их код проверяет наличие:
  //   `requestCloudSignIn`, `cloudSignInDone` — вход в Hermes Cloud из окна (SPEC HX3);
  //     контракт `=> void`, и промис заглушки уронил бы эффект (находка D-42).
  //   `presence` — их отчёт «человек за этим компьютером» для шлюза на другой машине;
  //     main сам ведёт соединение, своего отчёта не шлёт.
  //   `launchId` — номер запуска их главного процесса; без него их обложка
  //     (`app/redesign/artwork.ts`) сама берёт случайный на загрузку окна.
  requestCloudSignIn: undefined,
  cloudSignInDone: undefined,
  presence: undefined,
  //   `userDevice` — доступ агента с другой машины к этому компьютеру (UR73). У Hermes с 1.1 это
  //     «вкл/выкл», у нас три режима и свой мост: `aec/user-device/` → `window.aecpilot.userDevice`.
  userDevice: undefined,
  launchId: undefined,
  //   `setProfileBackend`, `clearProfileBackend` и их `confirm…` — выбор бэкенда профиля
  //     через их плагин (`sdk/profile-backend.ts`): профиль у нас живёт на одном ядре,
  //     которое держит main; без членов их SDK отвечает «эта сборка так не умеет».
  //   `adoptDesktopHalf` — принять десктопную половину плагина другой версии: их загрузчик
  //     десктопных плагинов (SPEC HX5); без члена диалог расхождения не предлагает «принять».
  //   `revalidateConnection` — их главный процесс перепроверяет описание шлюза после сна;
  //     у нас соединение держит main (реестр паритета), и донор без члена просто идёт дальше.
  setProfileBackend: undefined,
  clearProfileBackend: undefined,
  confirmSetProfileBackend: undefined,
  confirmClearProfileBackend: undefined,
  adoptDesktopHalf: undefined,
  revalidateConnection: undefined,
  // `skipIntro` (0.21.3, задача 3.B5в) — флаг запуска «пропустить заставку»
  // (`HERMES_SKIP_INTRO=1`) той же поверхности: их `isIntroRevealEnabled()`
  // читает его после `isOnboardingEnabled()`, которая у нас всегда ложь.
  // Булево — объявлен отсутствующим по той же причине, что флаг выше.
  skipIntro: undefined,
  // `localModelsEnabled` — локальные модели (SPEC UR39, берём). Их главный
  // процесс включает флаг на Windows и macOS безусловно; рантайм и все данные
  // живут в ядре (`/api/local-models/*`), окну нужен только этот флаг.
  localModelsEnabled: true,
  // `resolveFavicon` — иконка САЙТА коннектора, которую их главный процесс
  // скачивает с этого сайта (`electron/favicon.ts`). Их же ветка на
  // отсутствие — монограмма вместо иконки (`components/ui/favicon.tsx`
  // проверяет наличие члена). Заглушка отдала бы истинный прокси, и каждая
  // отрисовка ждала бы отклонённый промис; главный процесс у нас в чужие
  // сайты за украшением не ходит.
  resolveFavicon: undefined,
  // Члены, приехавшие с пином 0.21.5 (задача 3.B6), чей контракт — не промис,
  // и заглушка на их форме соврала бы «есть». Их главный процесс отдаёт то,
  // чего у нашего нет:
  //   `hudModifier` — жест Ctrl+Alt для их окна-HUD: берём после сборки их
  //     нативного помощника (D-146), до тех пор ряд настроек не показывается;
  //   `windowControls` — кнопки окна под WSLg, `screenshot` — снимок окна
  //     жестом двух Command: только Linux / только macOS (SPEC HX29).
  // `minimizeToTray` и F12 как назначаемая клавиша подключены задачей 3G.23 —
  // ниже, рядом с запретом F12.
  hudModifier: undefined,
  screenshot: undefined,
  windowControls: undefined,
  // Члены, приехавшие с пином 0.22.2 (задача T20.7). Объявлены отсутствующими,
  // потому что их код проверяет НАЛИЧИЕ члена, а заглушка ответила бы «есть»:
  //   поверхности, которых в продукте нет: `assumeFreshInstall` (их онбординг,
  //     HX26), `freeTierChallenge` (вход в их облако, HX3), `desktopMetrics`
  //     (телеметрия для Nous, HX31), `updateHold` (их обновлятор, HX4),
  //     `localSkin` (оформление из их `display.skin` до подключения шлюза —
  //     у нас тема своя);
  //   их второе окно предпросмотра и окно комнаты специалистов (`windowRelay`)
  //     — их ветка на отсутствие оставляет всё в одном окне;
  //   `probeLocalBackend` — переключатель «эта машина / удалённый шлюз» в
  //     боковой панели: шлюз у нас один, свой, и пункт без члена не рисуется;
  //   `getEmbedHostOrigin` — их локальный http-источник для встроенного
  //     YouTube; без члена их код встраивает со своего источника, как раньше;
  //   `logLine` объявлен `=> void` (см. ниже, D-42): строки в их журнал их
  //     код зовёт через `?.`, и отсутствие — их же ветка. `setPreviewGuestHidden`
  //     стоял здесь до задачи T42.3 — теперь проброшен (см. ниже).
  assumeFreshInstall: undefined,
  desktopMetrics: undefined,
  freeTierChallenge: undefined,
  getEmbedHostOrigin: undefined,
  localSkin: undefined,
  logLine: undefined,
  probeLocalBackend: undefined,
  updateHold: undefined,
  windowRelay: undefined,
  // Члены, приехавшие с пином 0.23.0 (задача T52). Все необязательные в их
  // `global.d.ts`, и каждое место вызова проверяет НАЛИЧИЕ, так что отсутствие —
  // их же ветка, та самая, что работала у нас на 0.22.2:
  //   учёт загрузок их браузерной версии (`getStagedFileForAttach`,
  //     `getStagedFileDisplayName`) — у окна приложения таких загрузок нет;
  //     сам `stageFileForAttach` нужен и нам — он ниже (замечание 2026-12-21:
  //     «без него — прежним путём через путь к файлу» оказалось неверным, пути
  //     у перетащенного файла не было, и всё, кроме картинок, не прикладывалось);
  //   `getAudioWsUrl`, `getGatewayFileStreamUrl` — адреса сокета речи и
  //     потока файла с билетом шлюза в URL: в окне нет ни сокета, ни токена
  //     (SPEC C9), речь идёт через главный процесс;
  //   `pluginFiles`, `reconcileDesktopPluginsReport`, `spellcheckDictionary` —
  //     файлы, сверка и словарь ИХ десктопных плагинов (загрузчик — SPEC HX5,
  //     не берём; правый клик по слову — наш `context-menu-spellcheck`);
  //   `uiPreferences` — общие настройки Desktop и их веб-приложения (SPEC HX33:
  //     веб-приложения нет, настройки окна остаются в localStorage).
  getAudioWsUrl: undefined,
  getGatewayFileStreamUrl: undefined,
  getStagedFileDisplayName: undefined,
  getStagedFileForAttach: undefined,
  pluginFiles: undefined,
  reconcileDesktopPluginsReport: undefined,
  spellcheckDictionary: undefined,
  uiPreferences: undefined,
  // Приехали с ядром v1.1.2 (T147). Каждый необязателен у них, и место вызова само
  // проверяет наличие, поэтому отсутствие — их же ветка:
  //   `followDesktopHalf` — их плагины внутри окна (SPEC HX5);
  //   `remoteOnlyBackend`, `remoteLaunch`, `onRemoteLogout`, `relayOwnerId`,
  //     `getConnectionTarget`, `onAgentRosterChanged` — их сборка без своего ядра, облако и
  //     список чужих компьютеров (SPEC HX3, HX4): у нас одно соединение, его держит main;
  //   `transferSource` — перенос агентов в их облако (SPEC HX3);
  //   `localProfile` — какой профиль показать до ответа ядра: без него берётся активный;
  //   `getStagedMediaMime`, `uploadLocalFile` — загрузка из вкладки браузера (SPEC HX33):
  //     окно приложения передаёт сам файл;
  //   `setArchiveUndoShortcutActive`, `onUndoShortcut`, `setPreviewSelectAllActive`,
  //     `onPreviewSelectAll` — пункты меню «Правка» macOS: на Windows Ctrl+Z и Ctrl+A
  //     ловит сама страница;
  //   `getRemoteDisplayReason` — программная отрисовка в сеансе удалённого рабочего
  //     стола: наш main её не включает, сообщать не о чем.
  followDesktopHalf: undefined,
  getConnectionTarget: undefined,
  getRemoteDisplayReason: undefined,
  getStagedMediaMime: undefined,
  localProfile: undefined,
  onAgentRosterChanged: undefined,
  onPreviewSelectAll: undefined,
  onRemoteLogout: undefined,
  onUndoShortcut: undefined,
  relayOwnerId: undefined,
  remoteLaunch: undefined,
  remoteOnlyBackend: undefined,
  setArchiveUndoShortcutActive: undefined,
  setPreviewSelectAllActive: undefined,
  transferSource: undefined,
  uploadLocalFile: undefined,

  // Owner's remark 2026-12-21: a dropped `.txt` or `.docx` was refused with «Could not
  // attach». Their composer asks this member for a path of a dropped file that is not a
  // picture; unserved, it had none. The answer is the file's own path on this computer: the
  // chip carries it, and `file.attach` makes the core read a file of the project in place and
  // copy any other into its attachments. A drop with no path here (dragged out of a mail
  // client), or any drop while the core runs on another machine, is copied first
  // (`attachments:save-file`) — the core there reads its bytes, and our reader admits the copy.
  async stageFileForAttach(file: File): Promise<string> {
    const own = window.aecpilot.pathForFile(file)
    if (own && !isDesktopFsRemoteMode()) return own
    // Review 2026-12-21: refuse before reading, or a multi-gigabyte model is read whole.
    if (file.size > MAX_ATTACHMENT_BYTES) {
      throw new Error(aecT('shim.fileTooLarge', MAX_ATTACHMENT_BYTES / (1024 * 1024)))
    }
    const saved = await window.aecpilot.saveDroppedFile(
      new Uint8Array(await file.arrayBuffer()),
      file.name
    )
    if (!saved.ok) throw new Error(saved.error)
    return saved.path
  },

  // Their boot flow asks for a connection descriptor, builds a ws:// URL from
  // it and hands that to the client's `connect()`. Ours ignores the URL — main
  // owns the socket — so the honest answer is a descriptor that names the IPC
  // bridge and carries NO credential. Nothing dials it: their REST goes through
  // `api` below, their plugin socket is removed, and the speech stream is
  // main's socket reached over IPC (task 3.7a).
  getConnection(profile?: null | string): Promise<unknown> {
    const local = (): unknown => runtimeConnection(null, profile ?? null)

    // Мост может ещё не стоять (ранний вызов, тест) — это не повод отвечать
    // отказом: их пул читает ответ и без него не открывает клиента вовсе.
    if (!globalThis.window?.aecpilot) return Promise.resolve(local())

    return window.aecpilot
      .getConnection()
      .then((view) => runtimeConnection(view, profile ?? null), local)
  },

  // No pool to keep warm: one backend, owned by main, alive for as long as the
  // app is. Resolving true is the truthful answer to "is it still there".
  touchBackend(): Promise<{ ok: boolean }> {
    return Promise.resolve({ ok: true })
  },

  // D-133. Их плагин специалистов берёт «владельца» чата из строки списка, а
  // строка получает маршрут `{connectionId, profile}` только отсюда. Без него
  // открытие чата при активном ДРУГОМ специалисте не знало владельца (их
  // вторичный профиль идёт без connectionId) и возобновление молча не уходило.
  // Источник у нас один. Для удалённого подключения список пуст — строки
  // остаются прежними: их путь по чужому connectionId у нас не проверен.
  async getAgentRoster(): Promise<unknown> {
    const view = await window.aecpilot.getConnection()
    if (view && view.mode !== 'local') return { agents: [], sources: [] }
    const { profiles } = await window.aecpilot.listProfiles()
    const label = aecT('shim.thisComputer')
    return {
      agents: profiles.map((row) => ({
        connectionId: 'local',
        connectionKind: 'local',
        connectionLabel: label,
        profile: row.name,
        handle: row.name
      })),
      sources: [{ connectionId: 'local', label, kind: 'local', reachable: true }]
    }
  },

  // Task T59 (UR49): the microphone is let out by main for one recording, and only on a
  // press — `preload` refuses the call without a live user gesture.
  requestMicrophoneAccess(): Promise<boolean> {
    return requestMicrophone()
  },

  // Task 3.19. Every "open this in a browser" in their code lands here: the
  // OAuth sign-in URL, a provider's docs link, a link clicked in the terminal
  // pane. The URL is not ours — it comes from the core or from a model's answer
  // — so it goes through main, where `decideExternalLink` allows http/https/mailto
  // and refuses everything else (`file:`, `javascript:`, …). The renderer never
  // navigates to it and never opens a window for it.
  //
  // Task T138: a file of this computer («Открыть изображение», a row of the library) never
  // goes to the OS — it opens here, in the document window or the preview, and only when it
  // belongs to the project or its sources; otherwise the person is told why not.
  openExternal(url: string): Promise<unknown> {
    if (isLocalFileTarget(url)) return openLocalFile(url)
    return window.aecpilot.openExternalLink(url)
  },

  // Task 3.17. Their composer's paperclip menu adds files and folders to the
  // agent's CONTEXT (as `@file:` / `@folder:` references, not uploads) through
  // this member. Unbridged it rejected a promise nobody awaits, so "Files" and
  // "Folder" quietly did nothing — the same silent failure `openExternal` had
  // before 3.19. The dialog itself runs in main: a path the renderer did not
  // get from a human through a trusted dialog is a path it must not have.
  selectPaths(options?: {
    title?: string
    defaultPath?: string
    directories?: boolean
    multiple?: boolean
    filters?: Array<{ name: string; extensions: string[] }>
  }): Promise<string[]> {
    return window.aecpilot.selectPaths(options)
  },

  // Task 3.26 (SPEC HX14). Interface scale is accessibility — an engineer reads
  // drawings for hours — and it is one of the two window-appearance features
  // SPEC keeps. Main owns the level (it is per-webContents, must survive a
  // restart and must be the same in a second window), so this is a thin
  // mapping onto our IPC in their shape: `get` / `setPercent` / `onChanged`.
  //
  // Unbridged it was worse than missing: their `store/zoom.ts` checks
  // `if (window.hermesDesktop?.zoom)` — the stand-in proxy passes — and then
  // calls `zoom.get().then(…)` with no catch, so every boot raised an
  // unhandled rejection while the settings row stayed on a number that
  // nothing could change (finding D-41).
  zoom: {
    get(): Promise<{ level: number; percent: number }> {
      return window.aecpilot.getZoom()
    },
    setPercent(percent: number): void {
      void window.aecpilot.setZoomPercent(percent)
    },
    // Задача 3E.24. Их контракт объявляет этого члена необязательным, и без него
    // их же путь контекстного меню внутри гостя делил на `|| 1`, то есть не
    // делил вовсе: при масштабе ≠ 100 % меню уезжало от места нажатия.
    factor(): number {
      return window.aecpilot.zoomFactor()
    },
    onChanged(callback: (payload: { level: number; percent: number }) => void): () => void {
      return window.aecpilot.onZoomChanged(callback)
    }
  },

  // Task 3.26 (SPEC HX14). Importing a VS Code theme is a Non-Goal: it reads a
  // foreign config off the marketplace and pulls a network dependency for
  // decoration. Declared ABSENT rather than left unbridged so their own
  // `if (!api?.fetchMarketplace)` branch answers with a sentence instead of a
  // proxy call that rejects — and so the marketplace search resolves to an
  // empty list through their own `?? Promise.resolve([])`.
  themes: undefined,

  // Task 3.18. Their settings row writes the preference into their own storage
  // and calls this; main owns the real blocker and its own copy, so an
  // overnight run survives a restart of the app.
  // Задача 3.12 (SPEC UR20). К какому ядру подключено приложение.
  //
  // Их форма ответа шире нашей: там ещё облако (SPEC HX3 — исключено).
  // Недостающие поля отдаются пустыми, а не выдумываются: их экран читает
  // `mode` и рисует ту вкладку, которая нужна.
  getConnectionConfig(_profile?: null | string): Promise<unknown> {
    return window.aecpilot.getSavedConnection().then(asDonorConnection)
  },

  saveConnectionConfig(payload: DonorConnectionInput): Promise<unknown> {
    return window.aecpilot.saveConnection(toOurInput(payload)).then((result) => {
      if (!result.ok) throw new Error(result.error ?? aecT('shim.settingNotSaved'))
      return asDonorConnection(result.config)
    })
  },

  applyConnectionConfig(payload: DonorConnectionInput): Promise<unknown> {
    return window.aecpilot.applyConnection(toOurInput(payload)).then((result) => {
      if (!result.ok) throw connectionFailure(result.error, result.sshError)
      return asDonorConnection(result.config)
    })
  },

  testConnectionConfig(payload: DonorConnectionInput): Promise<unknown> {
    return window.aecpilot.testConnection(toOurInput(payload))
  },

  // Задача T111: какой вход у сервера по адресу — до токена. Заглушка отказывала, и
  // «Проверить» в их форме показывал «…is not bridged in AECPilot». Наш сервер входит
  // только по токену; проба идёт из главного процесса.
  probeConnectionConfig(remoteUrl: string) {
    return window.aecpilot.probeConnection(remoteUrl)
  },

  // Вход по OAuth — это их облако (SPEC HX3). Объявлено отсутствующим, а не
  // оставлено заглушке: их экран проверяет наличие члена и без него не рисует
  // кнопку входа вместо поля токена.
  oauthLoginConnectionConfig: undefined,
  oauthLogoutConnectionConfig: undefined,

  // Подключение через ssh (задача 3.12). Список берётся из `~/.ssh/config`
  // человека: имена, которые он уже настроил, — то, чем он и мыслит. Читается
  // только config; приватные ключи не открываются никогда и ни для чего.
  sshConfigHosts(): Promise<unknown> {
    return window.aecpilot.sshHosts()
  },

  sshResolveHost(host: string): Promise<unknown> {
    return window.aecpilot.sshResolveHost(host)
  },

  // Задача 3H.3: табличка слова-активатора (задача 3.7b, отдельное окно поверх
  // всех) снята вместе со всем голосом — SPEC HX19. Член объявлен отсутствующим:
  // их `wakeIndicator?.setState` на `undefined` молча ничего не делает.
  wakeIndicator: undefined,

  // Задача 3.24. Плавающая лента. Их проверка возможности — `typeof
  // …hud?.open === 'function'`, и на заглушке она проходит: переключатель HUD в
  // заголовке показывался и ничего не делал (подвид D-41).
  //
  // `onCursor` проброшен, но на Windows и macOS не приходит НИКОГДА — и это их
  // замысел, а не пробел: там поток `mousemove` держит `forward: true`, а
  // подмена курсора нужна только Linux, где этой опции нет.
  hud: {
    open(request?: { sessionId?: null | string; profile?: null | string }): Promise<{
      ok: boolean
    }> {
      return window.aecpilot.openHud(request)
    },
    close(): Promise<{ ok: boolean }> {
      return window.aecpilot.closeHud()
    },
    setIgnoreMouse(ignore: boolean): void {
      window.aecpilot.setHudIgnoreMouse(ignore)
    },
    beginMove(): void {
      window.aecpilot.beginHudMove()
    },
    endMove(): void {
      window.aecpilot.endHudMove()
    },
    moveBy(size: { width: number; height: number }): void {
      window.aecpilot.moveHudBy(size)
    },
    setBounds(bounds: { x: number; y: number; width: number; height: number }): void {
      window.aecpilot.setHudBounds(bounds)
    },
    setVibrancy(on: boolean): Promise<{ ok: boolean }> {
      return window.aecpilot.setHudVibrancy(on)
    },
    setSession(sessionId: null | string): void {
      window.aecpilot.setHudSession(sessionId)
    },
    onGoto(_callback: (sessionId: string) => void): () => void {
      // Их «перейти к разговору из ленты» ведёт в ГЛАВНОЕ окно. Пока лента
      // одна и открывается на нужной сессии сразу, отдельного перехода нет —
      // подписка честно ничего не присылает.
      return () => {}
    },
    onChanged(callback: (state: { open: boolean; sessionId: null | string }) => void): () => void {
      return window.aecpilot.onHudChanged(callback)
    },
    onCursor(_callback: (point: { x: number; y: number } | null) => void): () => void {
      return () => {}
    }
  },

  // Задача 3.14. Их проверка возможности — `typeof
  // window.hermesDesktop?.openWindow === 'function'` (`store/windows.ts`), и на
  // заглушке она проходит: та ВЫЗЫВАЕМА. То есть пункт «открыть в новом окне»
  // показывался и раньше — он просто ничего не делал (подвид D-41).
  openWindow(): Promise<{ ok: boolean; error?: string }> {
    return window.aecpilot.openAppWindow()
  },

  openSessionWindow(
    sessionId: string,
    options?: { watch?: boolean }
  ): Promise<{ ok: boolean; error?: string }> {
    return window.aecpilot.openSessionWindow(sessionId, options?.watch === true)
  },

  // Задача 3E.5 (UR31). Вынос вкладки браузера в своё окно. Их проверка
  // возможности — снова `typeof … === 'function'` (`store/windows.ts`), то
  // есть до этой строки кнопка «вынести» показывалась и молчала: тот же
  // подвид D-41, что у `openWindow`.
  openBrowserWindow(tabId: string): Promise<{ ok: boolean; error?: string }> {
    return window.aecpilot.openBrowserWindow(tabId)
  },

  // Задача 3E.5 (UR31, риск R13). Их же helper (`lib/preview-reach.ts`) зовёт
  // это ТОЛЬКО при удалённом шлюзе и переживает отсутствие члена — но
  // пережить и означало бы «показать пустую панель молча».
  reachPreviewUrl(url: string): Promise<string> {
    return window.aecpilot.reachPreviewUrl(url)
  },

  // Задача 3E.8 (UR30, отменённый HX12). Окно ОС под нашим. Их ветка на
  // отсутствие члена уже написана (`desktop-bridge.ts` отвечает пустым
  // текстом), но пустой ответ инструмента ядро ждёт все свои 30 секунд —
  // «агент завис» дороже отказа. Отвечаем всегда, в том числе отказом со
  // словами.
  readWindowBelow(): Promise<unknown> {
    return window.aecpilot.readWindowBelow()
  },

  // Задача 3L.11 (SPEC HX7-прим., решение владельца 2026-10-12). Живой
  // оболочки больше нет — раздел снова ОБЪЯВЛЕН ОТСУТСТВУЮЩИМ, как до 3E.8:
  // заглушка-прокси ответила бы «есть». Их `providers-settings.tsx` по
  // `Boolean(...terminal)` решает, предлагать ли «Отключить в терминале» у
  // внешнего провайдера (Claude Code); без раздела он показывает свою
  // подсказку «отключите в самом инструменте».
  terminal: undefined,

  // Задача 3E.26 (SPEC UR22, замечание D-75). Их кнопка «открыть в браузере».
  // До неё их панель отвечала отказом: `lib/local-preview.ts` зовёт
  // `bridge.openPreviewInBrowser`, а моста не было — и гвард непроброшенных
  // членов этого не видел, потому что вызов идёт через псевдоним (замечание
  // D-76, задача 3E.28).
  //
  // ОТКАЗ ПОДНИМАЕТСЯ ОШИБКОЙ: их код ловит её и показывает человеку текст
  // (`notifyError`). Молчаливый `undefined` означал бы «открыл», хотя не открыл.
  async openPreviewInBrowser(url: string): Promise<void> {
    const answer = await window.aecpilot.openPreviewInBrowser(url)

    if (!answer.ok) throw new Error(answer.error)
    // Содержимое вкладки выгружено файлом и открыто снаружи — это ослабление
    // обещания UR22, и человек узнаёт о нём в ту же секунду.
    if (answer.exported) noticePreviewLeftSandbox()
  },

  // Задача 3E.25 (SPEC UR22, замечание D-75). Живая перезагрузка предпросмотра:
  // их панель умеет её сама и ждёт ровно этих членов. Без них она молча не
  // следила (`preview-pane.tsx` проверяет наличие члена), то есть агент правил
  // файл, а человек смотрел на прошлую версию.
  //
  // ОТКАЗ ПОДНИМАЕТСЯ ОШИБКОЙ, а не пустым наблюдателем: их эффект ловит её и
  // печатает причину в консоль панели. Наблюдатель, который никогда ничего не
  // пришлёт, выглядел бы работающим.
  async watchPreviewFile(url: string): Promise<{ id: string; path: string }> {
    const answer = await window.aecpilot.watchPreviewFile(url)

    if (!answer.ok) throw new Error(answer.error)

    return answer.watch
  },

  // Задача 3E.31 (замечание D-79, решение владельца 2026-09-09). Их редактор
  // предпросмотра сохраняет правку этим членом, и до сих пор он был
  // непроброшен: их собственная честная ветка «Saving is not available»
  // (`lib/desktop-fs.ts`) до человека не доходила, потому что заглушка-прокси
  // истинна на вид, — вместо неё панель показывала внутреннюю ошибку с именем
  // члена. Взят ОДИН член из трёх: `renamePath` и `trashPath` мост по-прежнему
  // не отдаёт, и решение по ним записано в `donor-members.test.ts`.
  //
  // ОТКАЗ ПОДНИМАЕТСЯ ОШИБКОЙ: их `handleSave` ловит её и печатает текст под
  // кнопкой (`setSaveError`). Тихий успех означал бы «сохранено», хотя нет.
  async writeTextFile(filePath: string, content: string): Promise<{ path: string }> {
    const answer = await window.aecpilot.writePreviewText(filePath, content)

    if (!answer.ok) throw new Error(answer.error)

    return { path: answer.path }
  },

  // Дефект D-127. Их просмотр файла (`preview-file.tsx`) читает текст этим
  // членом; непроброшенный, он превращал любой текстовый файл в «Предпросмотр
  // недоступен». Отдан по правилу слежения — файл проекта либо выбранный
  // человеком; их загрузчик плагинов (SPEC HX5) по-прежнему получает отказ.
  async readFileText(filePath: string): Promise<{
    binary: boolean
    byteSize: number
    path: string
    text: string
    truncated: boolean
  }> {
    const answer = await window.aecpilot.readPreviewText(filePath)

    if (!answer.ok) throw new Error(answer.error)

    return {
      binary: answer.binary,
      byteSize: answer.byteSize,
      path: answer.path,
      text: answer.text,
      truncated: answer.truncated
    }
  },

  // Задача T72 (замечание владельца 4 на 0.1.0). «Открыть содержащую папку» на
  // карточке файла агента и в их меню файлов зовёт этот член; непроброшенный, он
  // отвечал «файла нет на этом компьютере». Забор — в главном процессе
  // (`reveal-path-pure.ts`): файл проекта или подключённой папки источников.
  // Их контракт — `boolean`, где `false` значит «не на этом компьютере»; отказ
  // забора поднимается ОШИБКОЙ со словами причины — их карточка показывает её
  // (`notifyError`), а `false` соврал бы о причине.
  async revealPath(filePath: string): Promise<boolean> {
    const answer = await window.aecpilot.revealPath(filePath)

    if (!answer.ok) throw new Error(answer.error)

    return true
  },

  // T159: a card of a FOLDER has one action — show it. The same fence as `revealPath`; the
  // folder is shown selected in the file manager, nothing is launched.
  async openDir(dirPath: string): Promise<{ ok: boolean; error?: string }> {
    return window.aecpilot.revealPath(dirPath)
  },

  // Дефект D-208. Их дерево файлов проекта в правой панели читает папку этим
  // членом и без него показывало «Недоступно». Правило — как у `readFileText`;
  // отказ приходит полем `error`, как у их главного процесса, и дерево
  // показывает его в узле. Их загрузчик плагинов (SPEC HX5) получает отказ.
  readDir(dirPath: string): Promise<{
    entries: { isDirectory: boolean; name: string; path: string }[]
    error?: string
  }> {
    return window.aecpilot.readPreviewDir(dirPath)
  },

  // Задача 3.B4 (SPEC UR4, пакет 9.7 донора). Их аннотации на предпросмотре:
  // человек обводит место на странице, панель снимает гостя и кладёт вырез в
  // композер. Приехало с 0.21.2 и взято решением владельца 2026-09-14.
  //
  // ОТКАЗ ПОДНИМАЕТСЯ ОШИБКОЙ: их `capture` ждёт data-URL и сам бросает
  // «preview capture is unavailable» на пустой ответ — заглушка-прокси
  // отдала бы отклонённый промис с именем члена вместо причины.
  // Task T52: their preview pane reads and drives the page for the agent only
  // through this lease since 0.23.0 — without it `read_preview` and
  // `drive_preview` refuse (`preview-drive-channels.ts`).
  beginPreviewGuestActivity(webContentsId: number): Promise<number> {
    return window.aecpilot.beginPreviewGuestActivity(webContentsId)
  },

  endPreviewGuestActivity(token: number): Promise<void> {
    return window.aecpilot.endPreviewGuestActivity(token)
  },

  executePreviewGuestScript(token: number, code: string): Promise<unknown> {
    return window.aecpilot.executePreviewGuestScript(token, code)
  },

  async capturePreview(payload: {
    rect?: { height: number; width: number; x: number; y: number }
    viewport?: { height: number; width: number }
    webContentsId: number
  }): Promise<string> {
    const answer = await window.aecpilot.capturePreview(payload)

    if (!answer.ok) throw new Error(answer.error)

    return answer.dataUrl
  },

  stopPreviewFileWatch(id: string): Promise<boolean> {
    return window.aecpilot.stopPreviewWatch(id)
  },

  onPreviewFileChanged(
    callback: (payload: { id: string; path: string; url: string }) => void
  ): () => void {
    return window.aecpilot.onPreviewFileChanged(callback)
  },

  // Задача 3E.25. Работа поделена по знанию: ПУТЬ приводит главный процесс
  // (правила путей знает node — их запасной разбор на Windows приклеивает
  // рабочую папку к абсолютному `D:\файл`), а КЛАССИФИКАЦИЮ делает их же
  // таблица расширений. Вторая такая таблица у нас разошлась бы с первой при
  // первом же переносе донора.
  async normalizePreviewTarget(target: string, baseDir?: string): Promise<null | PreviewTarget> {
    const raw = target.trim().replace(/^`|`$/g, '')

    if (raw === '') return null
    // Адрес — не файл: у их разбора для него своя ветка, и главному процессу там
    // делать нечего.
    if (/^https?:\/\//i.test(raw)) return localPreviewTarget(raw)

    const resolved = await window.aecpilot.resolvePreviewTarget(raw, baseDir)

    if (!resolved.ok) return null

    const classified = localPreviewTarget(resolved.absPath)

    // `source` — то, что назвал человек или агент: их панель показывает его как
    // подпись, и подменять его абсолютным путём значило бы потерять написанное.
    if (!classified) return null
    // T159: a folder and a missing file are typed answers of their contract — the card
    // offers the folder, or says there is no such file.
    const previewKind =
      resolved.kind === 'directory' || resolved.kind === 'missing'
        ? resolved.kind
        : classified.previewKind
    return { ...classified, previewKind, source: raw }
  },

  onBrowserPopoutClosed(callback: (tabId: string) => void): () => void {
    return window.aecpilot.onBrowserPopoutClosed(callback)
  },

  // Задача 3E.5 (UR31). Жест, не дошедший до страницы сам. Подписка обязана
  // вернуть ФУНКЦИЮ ОТПИСКИ: их эффект кладёт ответ прямо в `return`, и
  // промис на этом месте — находка D-42, уронившая дерево.
  onPreviewNav(callback: (command: 'back' | 'forward' | 'reload') => void): () => void {
    return window.aecpilot.onPreviewNav(callback)
  },

  // Задача 3.14. Пока окно было одно, вопроса не было. Теперь их может быть
  // несколько, и каждое получает те же события ядра — без этого члена звук
  // конца хода и чтение вслух срабатывали бы в КАЖДОМ окне (их же
  // `ownsAmbientCue` на непроброшенном члене отвечает «занимай», чтобы не
  // замолчать совсем).
  claimAmbientCue(key: string): Promise<boolean> {
    return window.aecpilot.claimAmbientCue(key)
  },

  // Задача 3.14, SPEC HX7. Запуск их текстового интерфейса в СТОРОННЕМ
  // терминале — не наша поверхность: интерфейс здесь мы. Объявлено
  // отсутствующим, а не оставлено заглушке, потому что их проверка возможности
  // — `typeof … === 'function'`, и на заглушке она проходит: пункт «открыть в
  // терминале» показывался бы и не работал.
  openSessionInTerminal: undefined,

  // С 0.22.2 их окно шлёт РЕЖИМ, а не булево (задача T20.7): строка `'off'`
  // истинна, и прежняя подпись держала бы машину бодрствующей вопреки выбору.
  setKeepAwake(mode: 'always' | 'off' | 'while-working' | boolean): void {
    void window.aecpilot.setKeepAwake(mode)
  },

  // ЧЛЕН, ОБЪЯВЛЕННЫЙ `=> void`, ОБЯЗАН ВОЗВРАЩАТЬ `void`.
  //
  // Восемь членов их моста объявлены `=> void`, и их код зовёт такой член в том
  // числе ТЕЛОМ эффекта: `useEffect(() => syncNativeTheme(mode, rendered), […])`.
  // Что вернёт член, то React запомнит как «функцию уборки» этого эффекта. У
  // непроброшенного члена заглушка возвращает ОТКЛОНЁННЫЙ ПРОМИС — и на втором
  // срабатывании эффекта React зовёт промис как функцию.
  //
  // Так и умирало приложение (находка D-42, разобрана 2026-08-21): тема ОС
  // менялась на тёмную — эффект срабатывал первый раз, промис оседал уборкой;
  // тема возвращалась в светлую — второе срабатывание, `destroy_ is not a
  // function`, всё дерево заменялось их аварийным экраном. Снаружи это
  // выглядело как «в тёмную уходит, обратно не возвращается».
  //
  // Поэтому ниже нет ни одного `=> void`-члена, оставленного заглушке: те, что
  // нужны, реализованы и возвращают `void`; те, что исключены объёмом,
  // объявлены ОТСУТСТВУЮЩИМИ — и тогда их же `?.` не доходит до вызова.
  // Проверяется тестом `void-members.test.tsx`.

  // Задача 3.26. Тема красит не только страницу: рамка окна, подложка до первой
  // отрисовки и материал окна на macOS живут в главном процессе. Это не
  // «отдельная тема тайтлбара» из HX14, а та же тема, доведённая до рамки.
  setNativeTheme(mode: 'dark' | 'light' | 'system'): void {
    window.aecpilot.setNativeTheme(mode)
  },

  // SPEC HX14: прозрачность окна и отдельная тема тайтлбара — Non-Goals. Плюс
  // окно у нас с обычной рамкой ОС, так что их `setTitleBarOverlay` не на что
  // накладывать.
  setTitleBarTheme: undefined,
  setTranslucency: undefined,

  // SPEC UR37 (задача 3E.10). Правый клик и орфография. Меню рисует их же
  // рендерер — здесь только то, чего окно не может само.
  contextMenuEdit(command: 'copy' | 'cut' | 'paste' | 'selectAll'): Promise<void> {
    return window.aecpilot.contextMenuEdit(command)
  },
  contextMenuCopyImage(): Promise<void> {
    return window.aecpilot.contextMenuCopyImage()
  },
  contextMenuSpellcheck(action: { kind: 'add' | 'replace'; word: string }): Promise<void> {
    return window.aecpilot.contextMenuSpellcheck(action)
  },
  contextMenuGuestAddWord(payload: { webContentsId: number; word: string }): Promise<void> {
    return window.aecpilot.contextMenuGuestAddWord(payload)
  },
  onContextMenuSpellcheck(
    cb: (facts: { misspelledWord: string; suggestions: string[] }) => void
  ): () => void {
    return window.aecpilot.onContextMenuSpellcheck(cb)
  },

  // SPEC UR35 (задача 3E.11). Раньше здесь стояло `undefined` по HX15 —
  // исключение отменено владельцем 05.09.2026, и оба члена проброшены.
  // Односторонние: сводка о ходе шлётся на каждую смену состава, переключатель
  // F12 — на каждое нажатие, и ответ ни тому, ни другому не нужен.
  setActiveWork(payload: { count: number; titles: string[] }): void {
    window.aecpilot.setActiveWork(payload)
  },
  setDisableF12(blocked: boolean): void {
    window.aecpilot.setDisableF12(blocked)
  },
  // Задача 3G.23 (D-146): F12 как назначаемая клавиша и трей — те же каналы,
  // что у их главного процесса. `setF12ShortcutActive` односторонний: промис
  // здесь стал бы «функцией уборки» их эффекта (D-42).
  setF12ShortcutActive(active: boolean): void {
    window.aecpilot.setF12ShortcutActive(active)
  },
  onF12Shortcut(cb: Parameters<Window['aecpilot']['onF12Shortcut']>[0]): () => void {
    return window.aecpilot.onF12Shortcut(cb)
  },
  // Task T129 (UR74): their row «start at login»; ours starts the program in the tray
  // (decision 0030), not a separate service of the core.
  gatewayService: {
    get: () => window.aecpilot.startAtLogin.get(),
    set: (on: boolean) => window.aecpilot.startAtLogin.set(on),
    onChanged: (cb: Parameters<Window['aecpilot']['startAtLogin']['onChanged']>[0]) =>
      window.aecpilot.startAtLogin.onChanged(cb)
  },
  minimizeToTray: {
    get: () => window.aecpilot.minimizeToTray.get(),
    set: (on: boolean) => window.aecpilot.minimizeToTray.set(on),
    onChanged: (cb: Parameters<Window['aecpilot']['minimizeToTray']['onChanged']>[0]) =>
      window.aecpilot.minimizeToTray.onChanged(cb)
  },

  // SPEC UR35 + C12. Версия НАША: их экран «о программе» показывает то, что
  // ответит этот член, и донорское имя с донорским номером были бы там прямой
  // неправдой о том, что человек запустил.
  getVersion() {
    return window.aecpilot.getVersion()
  },

  // macOS: перехват ⌘W ради выбора «вкладка или окно». На нашей платформе
  // решать нечего, и обещать перехват мы не будем.
  setPreviewShortcutActive: undefined,

  // Задача 3.8 (SPEC UR23, третий вход). Установка по внешней ссылке — канал, в
  // котором инициатор не человек и не агент, а содержимое, пришедшее снаружи.
  // У НАС ЭТОГО КАНАЛА НЕТ: приложение не регистрирует ни одной схемы в
  // операционной системе (`app.setAsDefaultProtocolClient` не вызывается — это
  // проверяется тестом `main/no-protocol-client.test.ts`), поэтому ссылке
  // неоткуда прийти.
  //
  // Объявлено ОТСУТСТВУЮЩИМ, а не оставлено заглушке, по двум причинам. Первая
  // — правда: их код спрашивает `?.`, и отсутствие члена читается как «канала
  // нет», тогда как заглушка притворяется подписчиком, который просто молчит.
  // Вторая — `signalDeepLinkReady` возвращает промис, и `void …?.()` на
  // заглушке давал НЕОБРАБОТАННОЕ ОТКЛОНЕНИЕ на каждом старте (тот же подвид
  // D-41, что у батареи).
  onDeepLink: undefined,
  signalDeepLinkReady: undefined,

  // Задача 3.29. Журнал приложения. `reportRendererError` зовёт их аварийный
  // экран в `componentDidCatch`: без него причина падения жила ровно столько,
  // сколько окно, и после перезапуска рассказать о случившемся было нечем.
  // Возвращает `void` — см. правило выше.
  reportRendererError(report: {
    label?: string
    boundary?: string
    message?: string
    componentStack?: string
  }): void {
    window.aecpilot.reportRendererError(report)
  },

  revealLogs(): Promise<{ ok: boolean; path: string; error?: string }> {
    return window.aecpilot.revealLogs()
  },

  getRecentLogs(): Promise<{ path: string; lines: string[] }> {
    return window.aecpilot.getRecentLogs()
  },

  takeCrashRecoveryNotices(): Promise<
    (
      | { kind: 'renderer-recovered'; reason: string; at: number }
      | { kind: 'previous-run-unclean'; startedAt: number | null; version: string | null }
    )[]
  > {
    return window.aecpilot.takeCrashRecoveryNotices()
  },

  // Задача 3.28 — работа, пока на приложение никто не смотрит.
  //
  // `notify` — единственный способ сказать «готово» человеку, который отошёл от
  // машины; КОГДА показывать, решает их собственное хранилище уведомлений, а
  // это только показ. Два подписчика рядом с ним — маршрут щелчка: по телу
  // уведомления их код открывает нужную сессию, по кнопке (macOS) отвечает на
  // запрос подтверждения.
  //
  // `getOnBattery` был непроброшен, и это не «кнопка молчит», а необработанное
  // отклонение промиса на КАЖДОМ старте: их `store/power.ts` зовёт его без
  // `catch` (тот же подвид D-41, что был у зума). Заодно возвращается смысл:
  // на батарее их страховочные опросы растягиваются вчетверо.
  //
  // `onPowerResume` возвращает приложение к жизни после сна машины. Их половина
  // — пересобрать своё состояние; наша, более важная в этой сборке, — в главном
  // процессе: сокет к шлюзу мог остаться открытым и мёртвым, и это проверяется
  // вопросом, а не верой (`revalidateGatewayAfterResume`).

  notify(payload: {
    title?: string
    body?: string
    silent?: boolean
    kind?: string
    sessionId?: string
    tag?: string
    actions?: { id: string; text: string }[]
  }): Promise<boolean> {
    return window.aecpilot.showNotification(payload)
  },

  // v1.0.3 (T123): their `store/native-notifications.ts` asks this once per window and
  // shows nothing until main answers yes — unbridged, every OS notification went quiet.
  notifySupported(): Promise<boolean> {
    return window.aecpilot.notificationsSupported()
  },

  onFocusSession(callback: (sessionId: string) => void): () => void {
    return window.aecpilot.onNotificationFocusSession(callback)
  },

  onNotificationAction(
    callback: (payload: { actionId: string; sessionId?: string }) => void
  ): () => void {
    return window.aecpilot.onNotificationAction(callback)
  },

  // Задача 3D.9. Уведомление их плагина сессии не имеет: щёлкнув по нему,
  // человек должен попасть в чат бота, а не в «никуда». Приёмник давно лежал
  // в зоне и работал — не было только этого канала.
  onNotificationActivate(
    callback: (payload: {
      actionId?: string
      activate?: string
      notifyId?: string
      tag?: string
    }) => void
  ): () => void {
    return window.aecpilot.onNotificationActivate(callback)
  },

  getOnBattery(): Promise<boolean> {
    return window.aecpilot.getOnBattery()
  },

  onBatteryChanged(callback: (onBattery: boolean) => void): () => void {
    return window.aecpilot.onBatteryChanged(callback)
  },

  // Задача T42.1 (их `keep-awake-offer`): их `store/keep-awake.ts` показывает
  // предложение по этому сигналу; решает главный процесс — один раз на компьютер.
  onKeepAwakeOffer(callback: () => void): () => void {
    return window.aecpilot.onKeepAwakeOffer(callback)
  },

  // Задача T42.3 (их `preview-guest-hidden`): их `preview-guest-offscreen.ts` сообщает,
  // какая вкладка браузера ушла из виду, — главный процесс не отдаёт ей жесты.
  setPreviewGuestHidden(webContentsId: number, hidden: boolean): void {
    window.aecpilot.setPreviewGuestHidden(webContentsId, hidden)
  },

  // Задача T42.2 (их `external-open-failed`): отказ ОС открыть ссылку показывает их
  // диалог с адресом вместо мёртвого клика.
  onExternalOpenFailed(callback: (payload: { url: string; message?: string }) => void): () => void {
    return window.aecpilot.onExternalOpenFailed(callback)
  },

  onPowerResume(callback: () => void): () => void {
    return window.aecpilot.onPowerResume(callback)
  },

  // Task 4D-15. Their composer's drop engine calls these two; without them a
  // dropped image hit the unbridged-member path and the attachment silently
  // was not one. `readFileDataUrl` answers for files `saveImageBuffer` just wrote and for
  // files of the open project and its sources (T138) — see main/attachments.ts for why it
  // is not a general reader.
  async saveImageBuffer(bytes: Uint8Array, extension: string): Promise<null | string> {
    const result = await window.aecpilot.saveAttachmentImage(bytes, extension)
    return result.ok ? result.path : null
  },

  async readFileDataUrl(filePath: string): Promise<string> {
    const result = await window.aecpilot.readAttachmentDataUrl(filePath)
    if (!result.ok) throw new Error(result.error)
    return result.dataUrl
  },

  // Задача 3.27 — четыре члена «наружу». Три из них разбирал бы один и тот же
  // вопрос: что делать с отказом. Их код различает три исхода, и шим обязан
  // отвечать в их форме, иначе кнопка врёт:
  //   получилось  → значение (`true` / путь) — их код показывает уведомление;
  //   отменили    → `false` / `''` / `{saved:false}` — про закрытый диалог
  //                 человеку не сообщают, и молчание здесь правильное;
  //   отказ/сбой  → ИСКЛЮЧЕНИЕ, потому что их `notifyError(error, …)` берёт
  //                 текст из `error.message`. Вернуть здесь `false` значило бы
  //                 показать отказ как отмену — то есть промолчать о том, что
  //                 файл не сохранён.
  //
  // Без этих четырёх кнопка «сохранить» у картинки была сломана в третью
  // сторону (находка D-41): заглушка-прокси ПРАВДИВА на вид, их проверка
  // `if (window.hermesDesktop?.saveImageFromUrl)` проходила, вызов отклонялся,
  // и человек получал «не удалось скачать картинку» вместо диалога.

  selectSavePath(options?: {
    defaultPath?: string
    filters?: Array<{ extensions: string[]; name: string }>
    title?: string
  }): Promise<null | string> {
    return window.aecpilot.selectSavePath(options)
  },

  // Ядро 0.22.2 (задача T20.10): картинка вложения в их лупе — адрес `blob:`.
  // Такой адрес живёт только в этом окне, главный процесс его не прочтёт и
  // отказывает по схеме (`classifySaveSource`). Поэтому картинку читаем здесь и
  // отдаём тем же путём, что картинку `data:`; граница главного процесса не
  // расширяется.
  async saveImageFromUrl(url: string): Promise<boolean> {
    const source = /^blob:/i.test(url.trim()) ? await blobUrlToDataUrl(url.trim()) : url
    const result = await window.aecpilot.saveImageOut(source)
    if (result.error !== undefined) throw new Error(result.error)
    return result.saved
  },

  async saveClipboardImage(): Promise<string> {
    const result = await window.aecpilot.saveClipboardImage()
    if (!result.ok) throw new Error(result.error)
    return result.path
  },

  // Ядро 0.21.3 (задача 3.B5в): очень большая вставка текста становится
  // `.txt`-вложением — та же форма ответа, что у картинки из буфера выше:
  // путь при удаче, исключение при отказе (их `notifyError` берёт текст из
  // `error.message`, а на `''` они оставляют вставку в поле).
  async savePastedText(text: string): Promise<string> {
    const result = await window.aecpilot.savePastedText(text)
    if (!result.ok) throw new Error(result.error)
    return result.path
  },

  // Task T52: their journal of uncertain sends survives a crash of the app
  // (`main/prepared-submissions.ts`); without it only localStorage holds it.
  preparedSubmissions: {
    read: (): Promise<string> => window.aecpilot.preparedSubmissions.read(),
    update: (key: string, entry: string | null): Promise<void> =>
      window.aecpilot.preparedSubmissions.update(key, entry),
    compareAndSet: (key: string, expected: string | null, entry: string | null) =>
      window.aecpilot.preparedSubmissions.compareAndSet(key, expected, entry)
  },

  // Task T52: main's wake-up for streaming in a hidden window
  // (`main/stream-work-clock.ts`); without it their clock runs on window timers.
  scheduleStreamWorkWake(token: string, delayMs: number | null): void {
    window.aecpilot.scheduleStreamWorkWake(token, delayMs)
  },

  onStreamWorkWake(callback: (token: string) => void): () => void {
    return window.aecpilot.onStreamWorkWake(callback)
  },

  // Task T52: `/save` — the gateway renders the transcript, main writes it where
  // the person chose (`main/save-text-file.ts`).
  saveTextFileAs(request: {
    content: string
    defaultPath?: string
    filters?: Array<{ extensions: string[]; name: string }>
    title?: string
  }): Promise<{ canceled?: boolean; path?: string; saved: boolean }> {
    return window.aecpilot.saveTextFileAs(request)
  },

  /** Task T88 debt: their profile delete hook. They clear only the cookies imported from a
   * real browser profile (HX36, not taken); ours clears the profile's whole preview jar, so a
   * profile created later under the same name does not open sites signed in. */
  dropPreviewSigninsForProfile(request: { profile: string }): Promise<{ ok: boolean }> {
    return window.aecpilot.clearPreviewProfileJar(request.profile)
  },

  /** Their rename hook moves the imported cookies to the new name. Ours clears the old name's
   * jar: the renamed profile signs in again, and no later profile inherits the old sign-ins. */
  migratePreviewSigninsForProfile(request: {
    oldProfile: string
    newProfile: string
  }): Promise<{ ok: boolean }> {
    return window.aecpilot.clearPreviewProfileJar(request.oldProfile)
  },

  async saveGatewayFile(payload: {
    path: string
    profile?: null | string
    suggestedName?: string
  }): Promise<{ canceled?: boolean; path?: string; saved: boolean }> {
    const result = await window.aecpilot.saveFileOut({
      path: payload.path,
      ...(payload.suggestedName === undefined ? {} : { suggestedName: payload.suggestedName })
    })
    if (result.error !== undefined) throw new Error(result.error)
    return {
      saved: result.saved,
      ...(result.canceled === undefined ? {} : { canceled: result.canceled }),
      ...(result.path === undefined ? {} : { path: result.path })
    }
  },

  profile: {
    set(name: string) {
      return window.aecpilot.useProfile(name)
    },
    /** Их «запомнить профиль к следующему запуску» после удачного переключения
     *  специалиста (D-185, задача 3H.22). У нас запоминать нечего: выбор живёт в
     *  главном процессе (`profiles:use`), а их липкий `POST /api/profiles/active`
     *  мы не зовём нарочно (см. `useProfile` в `shared/ipc.ts`). Без этого члена
     *  их код получал `remember is not a function` и показывал «Failed to switch
     *  to profile», хотя переключение уже состоялось. */
    remember(_name: string): Promise<void> {
      return Promise.resolve()
    }
  }
}

/** Everything else answers with its own name, so an unwired capability shows up
 * as one readable failure instead of `undefined is not a function`.
 *
 * Their bridge has three member shapes, and the stand-in has to answer in kind
 * or their code breaks on the SHAPE rather than on the missing capability —
 * both of the first boot's crashes were exactly that:
 *   method        `getVersion()`         → a rejected promise, named
 *   subscription  `onFoundInPage(cb)`    → a DISPOSER; a promise here tore the
 *                                          app down with "detachListener is
 *                                          not a function"
 *   namespace     `zoom.get()`,          → an object whose members are again
 *                 `zoom.onChanged(cb)`     one of these three
 * So the stand-in is a callable proxy that reproduces itself on property
 * access, with `then` deliberately absent — an accidental thenable would make
 * every `await` on it hang. */
const SUBSCRIPTION = /^on[A-Z]/

function unbridged(path: string): unknown {
  const member = path.slice(path.lastIndexOf('.') + 1)

  const call = SUBSCRIPTION.test(member)
    ? () => () => {}
    : () => Promise.reject(new Error(`window.hermesDesktop.${path} is not bridged in AECPilot`))

  return new Proxy(call, {
    get(_target, property) {
      // Never look like a promise, an iterable or a primitive.
      if (typeof property === 'symbol' || property === 'then' || property === 'toJSON') {
        return undefined
      }
      return unbridged(`${path}.${String(property)}`)
    }
  })
}

export function createHermesDesktopBridge(): HermesDesktop {
  const proxy = new Proxy(IMPLEMENTED, {
    get(target, property: string) {
      if (property in target) return target[property]
      return unbridged(property)
    },
    has() {
      return true
    }
  })

  return proxy as unknown as HermesDesktop
}

/** Installs the bridge on `window`. Called once, before React mounts. */
export function installHermesDesktopBridge(): void {
  window.hermesDesktop = createHermesDesktopBridge()
}
