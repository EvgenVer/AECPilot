// Задачи 3.12 и T131 (SPEC UR20, решение 0030). Здесь проверяется то, что обычно проверяют
// только руками у живого сервера: в каком порядке мы заходим на ту машину, что осталось после
// отказа и что бывает, когда соединение умирает уже после успеха.
//
// Сам `ssh` не запускается — вместо него поддельный процесс, который отвечает по команде. Предмет
// проверки не «работает ли ssh» (он работает), а наше поведение вокруг него. Настоящий `ssh` с
// настоящим ядром — `e2e/acceptance/live-t131-server-ssh.spec.ts`.

import { EventEmitter } from 'node:events'
import type { ChildProcess } from 'node:child_process'

import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import {
  configureSsh,
  openSshLink,
  probeSsh,
  reachablePreviewUrl,
  SshConnectError,
  stopSshTunnel
} from './ssh'
import type { SshTarget } from './ssh-pure'

const TARGET: SshTarget = {
  host: 'build.example.org',
  user: 'ivan',
  port: null,
  identityFile: '',
  remoteHermesPath: '',
  remoteProfile: ''
}

const ENDPOINT = {
  profile_id: '/home/ivan/.hermes',
  instance_id: 'i1',
  authority_epoch: 1,
  runtime_protocol: 1,
  api_origin: 'http://127.0.0.1:51234',
  capabilities: ['session-authority-v1'],
  supervisor: 'none'
}

class FakeSsh extends EventEmitter {
  killed: string[] = []
  exitCode: number | null = null
  signalCode: string | null = null
  requests: Array<Record<string, unknown>> = []
  onRequest: (request: Record<string, unknown>) => void = () => {}

  stderr = new EventEmitter()
  stdout = new EventEmitter()
  stdin = Object.assign(new EventEmitter(), {
    write: (chunk: string) => {
      const request = JSON.parse(chunk) as Record<string, unknown>
      this.requests.push(request)
      this.onRequest(request)
    },
    end: () => undefined
  })

  kill(signal?: string): boolean {
    this.killed.push(signal ?? 'SIGTERM')
    return true
  }

  /** Процесс закончился — как это увидел бы Node. */
  die(code = 255): void {
    this.exitCode = code
    this.emit('exit', code, null)
    this.emit('close', code, null)
  }

  fail(text: string): void {
    this.stderr.emit('data', Buffer.from(text, 'utf-8'))
  }

  say(text: string): void {
    this.stdout.emit('data', Buffer.from(`${text}\n`, 'utf-8'))
  }
}

/** Что та машина отвечает на каждый из трёх заходов; тест подменяет любой. */
interface Remote {
  shell: (proc: FakeSsh) => void
  attach: (proc: FakeSsh) => void
  tickets: (proc: FakeSsh) => void
  forward: (proc: FakeSsh) => void
}

const answering =
  (stdout: string, code = 0) =>
  (proc: FakeSsh) => {
    proc.say(stdout)
    proc.die(code)
  }
const attached = (payload: unknown, core = 'hermes'): string =>
  `AECCORE=${core}\nHermes Agent v1.0.3\n${JSON.stringify(payload)}`
const READY = attached({ state: 'ready', endpoint: ENDPOINT })

let spawned: FakeSsh[] = []
let args: string[][] = []
let remote: Remote
let previewAnswers: boolean[] = []
let freePorts: number[] = []
let clock = 0

const tunnels = (): FakeSsh[] =>
  spawned.filter((_proc, i) => args[i].at(-1)?.includes('gateway tickets'))

function setup(options: { freePort?: () => Promise<number> } = {}): void {
  spawned = []
  args = []
  previewAnswers = []
  freePorts = []
  clock = 0
  remote = {
    shell: answering('AECSHELL|%OS%|:OS|'),
    attach: answering(READY),
    tickets: (proc) => {
      proc.onRequest = ({ id }) => proc.say(JSON.stringify({ id, ok: true, ticket: `t-${id}` }))
      proc.say('Welcome!')
      proc.say(JSON.stringify({ type: 'hello', protocol: 1, endpoint: { instance_id: 'i1' } }))
    },
    forward: () => {}
  }
  configureSsh({
    spawnSsh: (argv) => {
      args.push(argv)
      const proc = new FakeSsh()
      spawned.push(proc)
      const command = argv.at(-1) ?? ''
      const step = command.includes('AECSHELL')
        ? remote.shell
        : command.includes('gateway attach')
          ? remote.attach
          : command.includes('gateway tickets')
            ? remote.tickets
            : remote.forward
      setImmediate(() => step(proc))
      return proc as unknown as ChildProcess
    },
    probe: async () => previewAnswers.shift() ?? false,
    freePort: options.freePort ?? (async () => freePorts.shift() ?? 45123),
    // Время идёт от ожидания — иначе тест на «не дождались» шёл бы минуту.
    wait: async (ms) => {
      clock += ms
      await new Promise((resolve) => setImmediate(resolve))
    },
    now: () => clock
  })
}

beforeEach(() => setup())

afterEach(async () => {
  await stopSshTunnel()
})

const refusal = async (): Promise<SshConnectError> =>
  openSshLink(TARGET).then(
    () => {
      throw new Error('ожидался отказ')
    },
    (error: unknown) => error as SshConnectError
  )

describe('успешное подключение', () => {
  it('оболочка → шлюз → одна сессия с туннелем и билетами', async () => {
    const link = await openSshLink(TARGET)

    expect(spawned).toHaveLength(3)
    expect(args[2].join(' ')).toContain('-L 127.0.0.1:45123:127.0.0.1:51234')
    expect(link.endpoint.api_origin, 'наш конец туннеля').toBe('http://127.0.0.1:45123')
    expect(link.alive()).toBe(true)
  })

  it('билет выдаётся на каждый запрос и называет профиль, кроме общего для окна', async () => {
    const link = await openSshLink(TARGET)

    expect(await link.mint('native-http', 'kr')).toBe('t-1')
    expect(await link.mint('interactive', 'kr')).toBe('t-2')
    expect(tunnels()[0].requests).toEqual([
      { id: 1, purpose: 'native-http', profile: 'kr' },
      { id: 2, purpose: 'interactive' }
    ])
  })

  it('отказ по профилю — ответ о профиле; иной отказ — «этого шлюза больше нет»', async () => {
    const link = await openSshLink(TARGET)
    const answer = (code: string) => {
      tunnels()[0].onRequest = ({ id }) =>
        tunnels()[0].say(JSON.stringify({ id, ok: false, error: { code, message: 'нет' } }))
    }

    answer('profile_not_served')
    await expect(link.mint('native-http', 'x')).rejects.toThrow(/^нет$/)
    answer('ticket_unavailable')
    await expect(link.mint('native-http', 'x')).rejects.toThrow(/^Gateway ticket/)
  })

  it('второе подключение не оставляет первого — иначе туннелей станет двое', async () => {
    await openSshLink(TARGET)
    await openSshLink(TARGET)

    expect(tunnels()).toHaveLength(2)
    expect(tunnels()[0].killed.length, 'старую сессию закрыли').toBeGreaterThan(0)
    expect(tunnels()[1].killed).toHaveLength(0)
  })

  it('два подключения разом оставляют одну сессию', async () => {
    const results = await Promise.allSettled([openSshLink(TARGET), openSshLink(TARGET)])

    expect(results.filter((result) => result.status === 'fulfilled')).toHaveLength(1)
    expect(tunnels().filter((proc) => proc.killed.length === 0)).toHaveLength(1)
  })
})

// Full review 2026-12-02 (L3): a connection being made was not known to a stop.
describe('остановка посреди подключения', () => {
  it.each(['shell', 'attach', 'tickets'] as const)('на шаге %s — процесс закрыт', async (step) => {
    remote[step] = () => void stopSshTunnel()

    expect((await refusal()).message).toContain('отменено')
    expect(spawned.at(-1)?.killed.length).toBeGreaterThan(0)
  })

  it('во время выбора порта — третья сессия не заводится', async () => {
    let release: (port: number) => void = () => {}
    let picking: () => void = () => {}
    const asked = new Promise<void>((resolve) => (picking = resolve))
    setup({
      freePort: () =>
        new Promise<number>((resolve) => {
          release = resolve
          picking()
        })
    })
    const started = refusal()
    await asked
    await stopSshTunnel()
    release(45123)
    await started

    expect(tunnels()).toHaveLength(0)
  })
})

describe('соединение оборвалось', () => {
  it('умершая сессия больше не выдаёт билетов, а ждущие получают отказ', async () => {
    const link = await openSshLink(TARGET)
    tunnels()[0].onRequest = () => {}
    const waiting = link.mint('interactive', null)
    tunnels()[0].die(255)

    await expect(waiting).rejects.toThrow(/^Gateway ticket/)
    await expect(link.mint('interactive', null)).rejects.toThrow(/^Gateway ticket/)
    expect(link.alive()).toBe(false)
  })

  it('остановка закрывает сессию, а не закрывшуюся добивает', async () => {
    await openSshLink(TARGET)
    await stopSshTunnel()

    expect(tunnels()[0].killed).toEqual(['SIGTERM', 'SIGKILL'])
  })
})

describe('не подключились — причина называется своим именем', () => {
  it.each([
    ['ivan@build.example.org: Permission denied (publickey).', 'auth-failed'],
    ['@@@ WARNING: REMOTE HOST IDENTIFICATION HAS CHANGED! @@@', 'host-key-changed']
  ])('%s', async (text, code) => {
    remote.shell = (proc) => {
      proc.fail(text)
      proc.die(255)
    }

    expect((await refusal()).sshError).toBe(code)
    expect(spawned, 'дальше первого захода не идём').toHaveLength(1)
  })

  it('отсутствие самого ssh — это ответ, а не падение приложения', async () => {
    remote.shell = (proc) => proc.emit('error', new Error('spawn ssh ENOENT'))

    expect((await refusal()).sshError).toBe('unknown')
  })

  it('сервер AECPilot не запущен — просим запустить его там, сами не поднимаем', async () => {
    remote.attach = answering(attached({ state: 'absent' }, 'server'), 3)

    expect((await refusal()).message).toContain('не запущен')
    expect(tunnels()).toHaveLength(0)
  })

  it.each([
    [127, 'hermes-not-found'],
    [2, 'update-required']
  ])('нет ответа, код %i → %s', async (exit, code) => {
    remote.attach = answering('AECCORE=hermes', exit)

    expect((await refusal()).sshError).toBe(code)
  })

  it('билеты выдаёт другой шлюз — не подключаемся', async () => {
    remote.tickets = (proc) =>
      proc.say(JSON.stringify({ type: 'hello', protocol: 1, endpoint: { instance_id: 'i9' } }))

    expect((await refusal()).message).toContain('another gateway')
    expect(tunnels()[0].killed.length).toBeGreaterThan(0)
  })

  it.each(['shell', 'attach', 'tickets'] as const)('молчание на шаге %s не вечно', async (step) => {
    remote[step] = () => {}

    expect((await refusal()).sshError).toBe('timeout')
    expect(spawned.at(-1)?.killed.length, 'за нами не остаётся процесса').toBeGreaterThan(0)
  })
})

describe('проверка подключения', () => {
  it('говорит, какое там ядро, и живому подключению не мешает', async () => {
    const link = await openSshLink(TARGET)

    expect(await probeSsh(TARGET)).toEqual({
      ok: true,
      host: 'build.example.org',
      remoteHermesVersion: 'Hermes Agent v1.0.3',
      remotePlatform: 'POSIX'
    })
    expect(args.at(-1)?.join(' ')).not.toContain('--start')
    expect(link.alive()).toBe(true)
  })

  it('Hermes без работающего шлюза — не отказ: он запустится при подключении', async () => {
    remote.attach = answering(attached({ state: 'absent' }), 3)
    expect((await probeSsh(TARGET)).ok).toBe(true)
  })

  it('остановленный сервер AECPilot — отказ с действием', async () => {
    remote.attach = answering(attached({ state: 'absent' }, 'server'), 3)
    const result = await probeSsh(TARGET)
    expect(result.ok).toBe(false)
    expect(result.error).toContain('Запустите')
  })

  it('сервер пустил, а ядра нет — это отдельный ответ с отдельным действием', async () => {
    remote.attach = answering('AECCORE=hermes', 127)
    const result = await probeSsh(TARGET)
    expect(result).toMatchObject({ ok: false, sshError: 'hermes-not-found' })
    expect(result.error).toContain('путь')
  })
})

describe('адрес предпросмотра при удалённом ядре (3E.5)', () => {
  // `localhost` в ответе агента означает петлю ТОЙ машины. Здесь на этом порту
  // либо ничего, либо чужое, и второе хуже первого: человек увидел бы не
  // пустоту, а постороннюю страницу и поверил бы ей.

  it('без туннеля адрес не трогается: переписывать нечего и не на что', async () => {
    expect(await reachablePreviewUrl('http://localhost:5173/x')).toBe('http://localhost:5173/x')
    expect(spawned.length, 'и лишней сессии ssh не завелось').toBe(0)
  })

  it('петлевой адрес уезжает на наш порт по НОВОЙ сессии с -N', async () => {
    await openSshLink(TARGET)

    freePorts = [45999]
    previewAnswers = [true]
    const reached = await reachablePreviewUrl('http://localhost:5173/отчёт?лист=2#низ')

    expect(reached, 'путь, запрос и якорь принадлежат странице, а не транспорту').toBe(
      'http://127.0.0.1:45999/%D0%BE%D1%82%D1%87%D1%91%D1%82?%D0%BB%D0%B8%D1%81%D1%82=2#%D0%BD%D0%B8%D0%B7'
    )

    const forwardArgs = args[3].join(' ')
    expect(forwardArgs).toContain('-L 127.0.0.1:45999:127.0.0.1:5173')
    expect(forwardArgs, 'команду на той стороне вторая сессия не запускает').toContain('-N')
    expect(forwardArgs).toContain('ExitOnForwardFailure=yes')
  })

  it('второй заход на тот же порт переиспользует проброс', async () => {
    await openSshLink(TARGET)

    freePorts = [45999]
    previewAnswers = [true]
    await reachablePreviewUrl('http://localhost:5173/')
    const after = spawned.length

    const again = await reachablePreviewUrl('http://localhost:5173/другая')
    expect(again).toContain('127.0.0.1:45999')
    expect(spawned.length, 'сессии не плодятся').toBe(after)
  })

  it('не петлевой адрес отсюда виден и так', async () => {
    await openSshLink(TARGET)

    // Возвращается СЛОВО В СЛОВО: чужой адрес мы даже не пересобираем.
    expect(await reachablePreviewUrl('https://пример.рф/a')).toBe('https://пример.рф/a')
    expect(spawned.length, 'ради чужого хоста проброс не поднимается').toBe(3)
  })

  it('проброс не поднялся — возвращается ИСХОДНЫЙ адрес, а не наш пустой порт', async () => {
    await openSshLink(TARGET)

    freePorts = [45999]
    // Порт на той стороне занят: `ExitOnForwardFailure` роняет сессию.
    remote.forward = (proc) => proc.die(255)
    const reached = await reachablePreviewUrl('http://localhost:5173/')

    expect(reached, 'иначе ошибка загрузки назвала бы адрес, которого агент не давал').toBe(
      'http://localhost:5173/'
    )
  })

  it('туннель закрыли — пробросы закрылись вместе с ним', async () => {
    await openSshLink(TARGET)

    freePorts = [45999]
    previewAnswers = [true]
    await reachablePreviewUrl('http://localhost:5173/')

    await stopSshTunnel()

    expect(
      spawned[3].killed.length,
      'порт, ведущий в никуда, опаснее отсутствующего'
    ).toBeGreaterThan(0)
  })
})
