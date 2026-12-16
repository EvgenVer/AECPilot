// Подключение к ядру через ssh — решения без процессов (задача 3.12, SPEC UR20).
//
// ЗАЧЕМ. В сети организации у сервера с ядром обычно нет порта, открытого
// наружу, — зато есть ssh, которым инженер и так туда ходит. Приложение находит
// по нему шлюз ядра НА ТОЙ машине, пробрасывает его порт к себе и получает
// одноразовый билет на каждое соединение (задача T131, решение 0030). Команды
// для той машины и разбор ответов — в `ssh-gateway-pure.ts`.
//
// ЧЕГО МЫ НЕ ДЕЛАЕМ, И ЭТО ГЛАВНОЕ.
//
// 1. НЕ ЧИТАЕМ КЛЮЧИ. Ни один приватный ключ не открывается этим кодом: путь к
//    ключу, если человек его назвал, передаётся самому `ssh` (`-i`), и дальше
//    им занимается ssh. Читать `~/.ssh/id_*` мы не имеем права ни для какой
//    цели — и не читаем.
// 2. НЕ ПРАВИМ `~/.ssh/config`. Он читается, чтобы предложить список хостов,
//    которые человек уже настроил, — и только.
// 3. НЕ СПРАШИВАЕМ ПАРОЛЬ. `BatchMode=yes`: у нашего `ssh` нет терминала, и
//    приглашение ввести пароль просто повисло бы навсегда. Вместо этого —
//    внятный отказ «настройте вход по ключу».
//
// БИЛЕТ НЕ ПОПАДАЕТ НИ В ОДНУ КОМАНДНУЮ СТРОКУ: он приходит в стандартном выводе
// сессии ssh и живёт секунды. Постоянного токена нет.

import { mainT } from './i18n'

/** Один хост из `~/.ssh/config`, как он нужен экрану. */
export interface SshHostEntry {
  alias: string
  hostName: string
  user: string
  port: number | null
  identityFile: string
}

/** Ошибки ssh в их словаре (`DesktopConnectionTestResult.sshError`). */
export type SshError =
  | 'auth-failed'
  | 'hermes-not-found'
  | 'host-key-changed'
  | 'timeout'
  | 'unknown'
  | 'unreachable'
  | 'unsupported-platform'
  // Ядро на той стороне старше 1.0: подключаться по билетам оно не умеет (T131).
  | 'update-required'

/**
 * Разбирает `~/.ssh/config` настолько, насколько нужно списку хостов.
 *
 * Разбор НАРОЧНО неполный: `Match`, `Include` и подстановки токенов вроде `%h`
 * не поддерживаются, и хосты с шаблоном (`*`, `?`) пропускаются — предлагать
 * человеку «подключиться к `*.example.org`» бессмысленно. Всё, что нам нужно, —
 * имена, которые он уже настроил; окончательное разрешение имени делает сам
 * `ssh`, и делает правильно.
 */
export function parseSshConfig(text: string): SshHostEntry[] {
  const entries: SshHostEntry[] = []
  // Список, а не одна запись: `Host a b` объявляет БЛОК, и всё, что стоит под
  // ним, относится к обоим именам. Одна «текущая» запись тихо приписала бы
  // настройки только последнему.
  let current: SshHostEntry[] = []

  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim()
    if (line === '' || line.startsWith('#')) continue

    const match = /^(\S+)\s+(.*)$/.exec(line)
    if (!match) continue

    const keyword = match[1].toLowerCase()
    const value = match[2].trim()

    if (keyword === 'host') {
      current = []
      for (const alias of value.split(/\s+/)) {
        // Шаблон пропускаем как ИМЯ, но блок остаётся текущим: иначе строки под
        // `Host *` приписались бы предыдущему хосту.
        if (alias.includes('*') || alias.includes('?') || alias === '') continue
        const entry: SshHostEntry = {
          alias,
          hostName: alias,
          user: '',
          port: null,
          identityFile: ''
        }
        entries.push(entry)
        current.push(entry)
      }
      continue
    }

    for (const entry of current) {
      if (keyword === 'hostname') entry.hostName = value
      else if (keyword === 'user') entry.user = value
      else if (keyword === 'port') {
        const port = Number.parseInt(value, 10)
        entry.port = Number.isFinite(port) && port > 0 && port < 65536 ? port : null
      } else if (keyword === 'identityfile') entry.identityFile = value
    }
  }

  return entries
}

export function resolveSshHost(
  entries: readonly SshHostEntry[],
  alias: unknown
): SshHostEntry | null {
  if (typeof alias !== 'string' || alias.trim() === '') return null
  const wanted = alias.trim()
  return entries.find((entry) => entry.alias === wanted) ?? null
}

export interface SshTarget {
  host: string
  user: string
  port: number | null
  identityFile: string
  /** Путь к `hermes` на той машине. Пусто — надеемся на PATH. */
  remoteHermesPath: string
  /** Профиль ядра на той машине (их `HERMES_HOME`). Пусто — умолчание. */
  remoteProfile: string
}

/**
 * Годится ли строка на роль части адресата `ssh`.
 *
 * Находка D-48. Адресат — ЕДИНСТВЕННЫЙ позиционный аргумент в нашем argv, и
 * getopt разбирает его наравне с остальными: значение вида `-oProxyCommand=…`
 * OpenSSH прочтёт как локальную опцию, а не как имя машины, и выполнит чужую
 * команду здесь. `spawn` без оболочки от этого не спасает — он убирает
 * интерпретацию оболочкой, а не разбор ключей самим ssh.
 *
 * Значение приходит из настроек, но написать их может окно: `connection:save`
 * принимает `unknown` и кладёт как есть. Проверка стоит здесь, у самого места
 * сборки argv, потому что в настройках уже может лежать значение, записанное
 * до этой правки, — граница проходит там, где строка становится аргументом.
 *
 * Пробел и управляющий символ отсекаются заодно: в имени машины им делать
 * нечего, а разъехаться по аргументам они могут. `@` тоже — иначе `user@host`
 * склеится не в ту пару. В имени пользователя Windows пробел законен («Иван Петров»).
 */
function isSafeDestinationPart(value: string, spaces = false): boolean {
  // Дефис запрещён только ПЕРВЫМ символом: `build-server` — обычное имя.
  if (value.startsWith('-')) return false
  // eslint-disable-next-line no-control-regex -- намеренно: управляющие символы в имени машины
  return !(spaces ? /[@\x00-\x1f]/ : /[\s@\x00-\x1f]/).test(value)
}

export function readSshTarget(raw: unknown): SshTarget | null {
  const value = (raw ?? {}) as Record<string, unknown>
  const address = typeof value.sshHost === 'string' ? value.sshHost.trim() : ''
  const separate = typeof value.sshUser === 'string' ? value.sshUser.trim() : ''
  // Трей сервера отдаёт адрес целиком, `пользователь@машина`, и человек вставляет его в поле
  // машины как есть.
  const at = separate === '' ? address.lastIndexOf('@') : -1
  if (at === 0) return null
  const host = address.slice(at + 1)
  const user = at === -1 ? separate : address.slice(0, at)
  if (host === '' || !isSafeDestinationPart(host)) return null

  // Пустой пользователь законен — тогда ssh берёт своего; непустой обязан быть
  // именем, а не ключом.
  if (user !== '' && !isSafeDestinationPart(user, true)) return null

  const port =
    typeof value.sshPort === 'number' && Number.isFinite(value.sshPort) ? value.sshPort : null

  return {
    host,
    user,
    port: port !== null && port > 0 && port < 65536 ? port : null,
    identityFile: typeof value.sshKeyPath === 'string' ? value.sshKeyPath.trim() : '',
    remoteHermesPath:
      typeof value.sshRemoteHermesPath === 'string' ? value.sshRemoteHermesPath.trim() : '',
    remoteProfile: typeof value.sshRemoteProfile === 'string' ? value.sshRemoteProfile.trim() : ''
  }
}

/** Аргументы `ssh` для одной команды на той машине. */
export function sshExecArgs(target: SshTarget, command: string): string[] {
  return [...sshBaseArgs(target), sshDestination(target), command]
}

/**
 * Аргументы `ssh` для проброса порта шлюза и выдачи билетов одной сессией.
 *
 * `-N` НЕ ставится: команда нужна — она выдаёт билеты. Проброс идёт в ту же
 * сессию (`-L`), поэтому туннеля без билетов и билетов без туннеля не бывает.
 * `ServerAlive*`: ноутбук уснул или сеть пропала — сессия кончается сама, и
 * подключение поднимается заново, а не висит до разрыва TCP.
 */
export function sshArgs(
  target: SshTarget,
  localPort: number,
  remote: { host: string; port: number },
  command: string
): string[] {
  const args = sshBaseArgs(target)
  args.push(
    '-o',
    'ExitOnForwardFailure=yes',
    '-o',
    'ServerAliveInterval=15',
    '-o',
    'ServerAliveCountMax=3',
    '-L',
    `127.0.0.1:${localPort}:${remote.host}:${remote.port}`
  )
  args.push(sshDestination(target), command)
  return args
}

/**
 * Аргументы для ДОПОЛНИТЕЛЬНОГО проброса — того, по которому видно `localhost`
 * ТОЙ машины (задача 3E.5, UR31, риск R13).
 *
 * ПОЧЕМУ ВТОРОЙ ПРОЦЕСС, А НЕ ВТОРОЙ `-L` У ПЕРВОГО. Порт нужен не в момент
 * подключения, а потом: агент поднял сервер на той стороне и просит его
 * показать. Добавить проброс к живой сессии умеет `ControlMaster`, но его нет
 * в OpenSSH под Windows — а продукт живёт на Windows. Отдельная сессия `-N`
 * (без команды) работает везде и умирает вместе со своим портом.
 *
 * `ExitOnForwardFailure` обязателен: без него `ssh` при занятом порте не
 * падает, а живёт дальше без проброса — и «страница не открывается» выглядело
 * бы как «сервер на той стороне не запустился».
 */
export function sshForwardArgs(target: SshTarget, localPort: number, remotePort: number): string[] {
  const args = sshBaseArgs(target)
  args.push(
    '-o',
    'ExitOnForwardFailure=yes',
    '-N',
    '-L',
    `127.0.0.1:${localPort}:127.0.0.1:${remotePort}`
  )
  args.push(sshDestination(target))
  return args
}

/** Имена, которые на той машине означают «эта же машина». */
const LOOPBACK_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]', '::1'])

/**
 * Порт, который адрес называет НА ТОЙ машине, или `null`, если адрес и так
 * доступен отсюда.
 *
 * Переписывать имеет смысл ровно петлю: `http://localhost:5173` в ответе агента
 * означает петлю ТОЙ машины, а у нас на этом порту либо ничего, либо чужое —
 * второе хуже первого. Всё остальное (чужой хост, `file:`, `data:`) отсюда
 * видно ровно так же, как оттуда, и трогать его незачем.
 */
export function loopbackPortOf(url: string): number | null {
  let parsed: URL
  try {
    parsed = new URL(url)
  } catch {
    return null
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null
  if (!LOOPBACK_HOSTS.has(parsed.hostname.toLowerCase())) return null

  const port = parsed.port === '' ? (parsed.protocol === 'https:' ? 443 : 80) : Number(parsed.port)
  return Number.isInteger(port) && port > 0 && port < 65536 ? port : null
}

/** Тот же адрес, но на нашем порту. Меняются ТОЛЬКО хост и порт: путь, запрос и
 * якорь принадлежат странице, а не транспорту. */
export function withLocalPort(url: string, localPort: number): string {
  try {
    const parsed = new URL(url)
    parsed.hostname = '127.0.0.1'
    parsed.port = String(localPort)
    return parsed.toString()
  } catch {
    return url
  }
}

/** Общие для всех наших вызовов `ssh` условия. */
function sshBaseArgs(target: SshTarget): string[] {
  const args = [
    // Пароль спросить некому — терминала нет; отказ лучше вечного ожидания.
    '-o',
    'BatchMode=yes',
    // Молча принять НОВЫЙ ключ хоста нельзя: это и есть та проверка, ради
    // которой ssh существует. Изменившийся ключ обязан стать ошибкой.
    '-o',
    'StrictHostKeyChecking=accept-new',
    '-o',
    'ConnectTimeout=15'
  ]

  if (target.port !== null) args.push('-p', String(target.port))
  if (target.identityFile !== '') args.push('-i', target.identityFile)

  return args
}

function sshDestination(target: SshTarget): string {
  return target.user === '' ? target.host : `${target.user}@${target.host}`
}

/** Одинарные кавычки для оболочки той машины: путь может содержать пробелы, а
 * подстановки в нём быть не должно. */
export function shellQuote(value: string): string {
  return `'${value.split("'").join(`'\\''`)}'`
}

/**
 * Что случилось, если не подключилось. Их словарь ошибок — не украшение: по
 * каждой из них человеку нужно СВОЁ действие, и «не удалось подключиться»
 * заменяет их все одним, после которого делать нечего.
 */
export function classifySshError(stderr: string): SshError {
  const text = stderr.toLowerCase()

  if (text.includes('remote host identification has changed')) return 'host-key-changed'
  if (text.includes('host key verification failed')) return 'host-key-changed'
  if (
    text.includes('permission denied') ||
    text.includes('too many authentication failures') ||
    text.includes('no supported authentication methods')
  ) {
    return 'auth-failed'
  }
  if (text.includes('timed out') || text.includes('operation timed out')) return 'timeout'
  if (
    text.includes('could not resolve hostname') ||
    text.includes('connection refused') ||
    text.includes('no route to host') ||
    text.includes('network is unreachable')
  ) {
    return 'unreachable'
  }
  // Оболочка входа не знает нашей команды. Это не «нет ядра» — это «сюда так зайти
  // нельзя», и человеку от этих двух ответов нужны разные действия.
  if (text.includes('not recognized as an internal')) return 'unsupported-platform'

  if (text.includes('command not found') || text.includes('no such file or directory')) {
    return 'hermes-not-found'
  }

  return 'unknown'
}

/** Что человеку делать с этой ошибкой. Текст — часть ответа, а не украшение к
 * нему: код ошибки без действия не помогает никому. */
export function sshErrorMessage(error: SshError): string {
  return mainT(`ssh.error.${error}`)
}
