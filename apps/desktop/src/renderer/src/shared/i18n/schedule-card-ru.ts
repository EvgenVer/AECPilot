// The card «Запланировать это задание?» is written by the core in English (`tools/cronjob_consent.py`,
// core 1.1.2): when the job runs, what it reaches, why it is offered. Here the core's own words around
// the job are said in Russian. The words of the job itself — its name, its prompt, a script — are what
// the person consents to, so they are never touched: the head of the line is read from its start and
// the facts after the prompt from its end, only as far as each of them is known.

import { RU_PLURAL } from '../../donor/i18n/ru_plural'

type Rule = readonly [RegExp, (...parts: string[]) => string]

const DAYS: Record<string, string> = {
  Mon: 'пн',
  Tue: 'вт',
  Wed: 'ср',
  Thu: 'чт',
  Fri: 'пт',
  Sat: 'сб',
  Sun: 'вс'
}
const MONTHS: Record<string, string> = {
  Jan: 'января',
  Feb: 'февраля',
  Mar: 'марта',
  Apr: 'апреля',
  May: 'мая',
  Jun: 'июня',
  Jul: 'июля',
  Aug: 'августа',
  Sep: 'сентября',
  Oct: 'октября',
  Nov: 'ноября',
  Dec: 'декабря'
}
const EVERY: Record<string, string> = {
  day: 'каждый день',
  weekday: 'по рабочим дням',
  monday: 'каждый понедельник',
  tuesday: 'каждый вторник',
  wednesday: 'каждую среду',
  thursday: 'каждый четверг',
  friday: 'каждую пятницу',
  saturday: 'каждую субботу',
  sunday: 'каждое воскресенье'
}

const DATE = /\b(Mon|Tue|Wed|Thu|Fri|Sat|Sun) ([A-Z][a-z]{2}) (\d{2}) (\d{2}:\d{2}(?::\d{2})?)/g

const dates = (text: string): string =>
  text.replace(DATE, (whole, day: string, month: string, date: string, time: string) =>
    MONTHS[month] ? `${DAYS[day]}, ${Number(date)} ${MONTHS[month]}, ${time}` : whole
  )

const span = (text: string): string =>
  text.replace(/(\d+)([hms])\b/g, (_whole, n: string, unit: string) => {
    return `${n} ${unit === 'h' ? 'ч' : unit === 'm' ? 'мин' : 'с'}`
  })

function every(count: string, unit: string): string {
  const n = Number(count)
  if (unit === 'm' && n % 1440 === 0) return every(String(n / 1440), 'd')
  if (unit === 'm' && n % 60 === 0) return every(String(n / 60), 'h')
  return `каждые ${n} ${unit === 'd' ? 'дн.' : unit === 'h' ? 'ч' : 'мин'}`
}

/** «9am», «9:30 pm», «09:00» on the 24-hour clock. */
function clock(hours: string, minutes?: string, half?: string): string {
  let hour = Number(hours)
  if (half) hour = (hour % 12) + (half.toLowerCase() === 'pm' ? 12 : 0)
  return `${String(hour).padStart(2, '0')}:${minutes || '00'}`
}

const runs = (n: string): string => `${n} ${RU_PLURAL(n, 'запуск', 'запуска', 'запусков')}`

const WHEN: readonly Rule[] = [
  [/^every (\d+)([mhd])\b/, every],
  [
    /^every (day|weekday|monday|tuesday|wednesday|thursday|friday|saturday|sunday)(?: at)? (\d{1,2})(?::(\d{2}))? ?(am|pm)?(?=,|$| [A-Z])/i,
    (day, hours, minutes, half) => `${EVERY[day.toLowerCase()]} в ${clock(hours, minutes, half)}`
  ],
  [/^once, /, () => 'один раз, '],
  [
    /, created paused: it will not run until resumed$/,
    () => '; создаётся на паузе — не запустится, пока вы его не возобновите'
  ],
  [/, runs until you stop it$/, () => ', повторяется, пока вы не остановите'],
  [/, 1 run only$/, () => ', только один запуск'],
  [/, (\d+) runs, last (.+)$/, (n, last) => `, всего ${runs(n)}, последний — ${last}`],
  [/, (\d+) runs$/, (n) => `, всего ${runs(n)}`],
  [
    /, each run starts up to ([\dhms ]+) late(?=,|$)/,
    (late) => `, начало каждого запуска сдвинуто не более чем на ${span(late)}`
  ],
  [/, first run /, () => ', первый запуск — ']
]

const place = (text: string): string =>
  text
    .replace(/\bnowhere \(saved to the job's history only\)/g, 'никуда (только в историю задания)')
    .replace(
      /\bnowhere \((.+?) has no destination configured; saved to the job's history only\)/g,
      'никуда (для «$1» не настроен получатель; только в историю задания)'
    )
    .replace(/\bthis chat\b/g, 'в этот чат')
    .replace(/\bthe (\S+) home channel\b/g, 'в основной канал $1')
    .replace(/^inbox\b/, 'во «Входящие»')

const model = (text: string): string =>
  text
    .replace(/^your main model, (.+)$/, 'вашей основной модели ($1)')
    .replace(/^your main model$/, 'вашей основной модели')
    .replace(/^(.+), the model set for scheduled jobs$/, '$1 — модели для заданий')

const FACTS: readonly Rule[] = [
  [/^results go to (.+)$/, (to) => `результат: ${place(to)}`],
  [/^failure notices go to (.+)$/, (to) => `сообщения об ошибках: ${place(to)}`],
  [/^runs on (.+)$/, (on) => `работает на ${model(on)}`],
  [/^copied into the chat's history$/, () => 'попадёт в историю чата'],
  [/^only looks things up, never acts$/, () => 'только ищет сведения, ничего не меняет'],
  [/^tools: every toolset cron jobs get$/, () => 'инструменты: все, доступные заданиям'],
  [/^tools: none$/, () => 'инструменты: нет'],
  [/^tools: your MCP servers$/, () => 'инструменты: ваши серверы MCP'],
  [/^tools: (.+) and your MCP servers$/, (names) => `инструменты: ${names} и ваши серверы MCP`],
  [/^tools: (.+)$/, (names) => `инструменты: ${names}`],
  [/^reads output of (.+)$/, (jobs) => `читает результат заданий: ${jobs}`],
  [/^runs in (.+)$/, (folder) => `работает в папке ${folder}`],
  [/^checks URL (\S+) first each run$/, (url) => `перед каждым запуском проверяет ${url}`]
]

const REACH: readonly Rule[] = [
  [/^it can use every toolset cron jobs get$/, () => 'может пользоваться всеми инструментами'],
  [/^it can use your MCP servers$/, () => 'может обращаться к вашим серверам MCP'],
  [/^it can use the MCP server (.+)$/, (name) => `может обращаться к серверу MCP ${name}`],
  [/^it can use (.+)$/, (names) => `может пользоваться инструментами: ${names}`],
  [/^it runs a script on this machine$/, () => 'запускает скрипт на этом компьютере'],
  [/^it posts to (.+)$/, (to) => `отправляет сообщения: ${place(to)}`]
]

const reach = (text: string): string =>
  text
    .split('; ')
    .map((one) => say(REACH, one) ?? one)
    .join('; ')

const LAST_LINES: readonly Rule[] = [
  [
    /^Why: Hermes suggested it; you did not ask for a job this turn$/,
    () => 'Почему: AECPilot предлагает сам, вы об этом не просили'
  ],
  [
    /^Why: you just had this done once; Hermes can repeat it for you$/,
    () => 'Почему: вы только что сделали это один раз, AECPilot может повторять'
  ],
  [/^Why: you said "(.*)"$/, (words) => `Почему: вы написали «${words}»`],
  [/^Note: (.+)$/, (what) => `Учтите: ${reach(what)}`],
  [/^Asks every time: (.+)$/, (what) => `Спрашивает каждый раз, потому что ${reach(what)}`],
  [
    /^Answer before (.+): after that first run this card saves nothing$/,
    (time) => `Ответьте до ${dates(time)}: после этого времени задание не сохранится`
  ],
  [
    /^Answer before (.+?) to keep "(.*)": after its first run it is not saved$/,
    (time, name) => `Ответьте до ${dates(time)}, иначе «${name}» не сохранится`
  ]
]

const FIELDS: Record<string, string> = {
  prompt: 'поручение',
  'what runs': 'что выполняется',
  skills: 'навыки',
  'reads output of': 'читает результат заданий',
  schedule: 'расписание',
  timezone: 'часовой пояс',
  'start delay': 'сдвиг начала',
  'catch-up window (minutes)': 'сколько минут догонять пропущенный запуск',
  'catch up missed runs': 'догонять пропущенные запуски',
  runs: 'число запусков',
  'delivers to': 'куда отправляет',
  'failure notices to': 'куда сообщает об ошибках',
  "copied into the chat's history": 'попадает в историю чата',
  monitor: 'проверка перед запуском',
  script: 'скрипт',
  tools: 'инструменты',
  workdir: 'папка',
  model: 'модель',
  state: 'состояние'
}
const FIELD = new RegExp(
  `(^|; )(${Object.keys(FIELDS)
    .map((name) => name.replace(/[()]/g, '\\$&'))
    .join('|')}): (?=[^]* -> )`,
  'g'
)

/** The first rule that fits the whole of `text`; null — none does. */
function say(rules: readonly Rule[], text: string): string | null {
  for (const [pattern, words] of rules) {
    const found = pattern.exec(text)
    if (found) return words(...found.slice(1))
  }
  return null
}

function whenRu(when: string): string {
  let said = when
  for (const [pattern, words] of WHEN) {
    said = said.replace(pattern, (...found: unknown[]) =>
      words(...(found.slice(1, pattern.exec(said)!.length) as string[]))
    )
  }
  return dates(said)
}

/** `"name" (when): what it does; fact; fact`. */
function jobRu(line: string): string {
  const head = /^"([^]*?)" \(([^]*?)\): /.exec(line)
  if (!head) return line
  const parts = line.slice(head[0].length).split('; ')
  for (let at = parts.length - 1; at > 0; at--) {
    const fact = say(FACTS, parts[at])
    if (fact === null) break
    parts[at] = fact
  }
  return `«${head[1]}» (${whenRu(head[2])}): ${parts.join('; ')}`
}

function editRu(line: string): string {
  const head = /^Change "([^]*?)": /.exec(line)
  if (!head) return line
  const changes = line
    .slice(head[0].length)
    .replace(FIELD, (_whole, before: string, name: string) => `${before}${FIELDS[name]}: `)
    .replace(/; next run (?=[A-Z][a-z]{2} [^;]*$)/, '; следующий запуск — ')
    .replace(/\(none\)(?= -> |; |$)/g, '(нет)')
  return `Изменить «${head[1]}»: ${dates(changes)}`
}

/** The text of a schedule card in Russian; what is not known stays as it came. */
export function scheduleCardRu(description: string): string {
  const lines = description.split('\n')
  const last: string[] = []
  while (lines.length > 1) {
    const words = say(LAST_LINES, lines[lines.length - 1])
    if (words === null) break
    last.unshift(words)
    lines.pop()
  }
  const body = lines.join('\n')
  const many = /^Schedule these (\d+) jobs:\n/.exec(body)
  let said: string
  if (many) {
    said = [
      `Заданий: ${many[1]}`,
      ...body
        .slice(many[0].length)
        .split(/\n(?=\d+\. ")/)
        .map((job) => {
          const number = /^\d+\. /.exec(job)?.[0] ?? ''
          return number + jobRu(job.slice(number.length))
        })
    ].join('\n')
  } else if (body.startsWith('Schedule "')) {
    said = jobRu(body.slice('Schedule '.length))
  } else {
    said = editRu(body)
  }
  return [said, ...last].join('\n')
}

/** An approval as the core sends it, its card in Russian. On the canonical wire the kind of the card
 * is `approval_kind`, and `kind` says only that it is an approval. */
export function approvalRu<T>(approval: T): T {
  const raw = approval as {
    approval_kind?: unknown
    description?: unknown
    jobs?: unknown
    kind?: unknown
  } | null
  const kind = raw?.approval_kind ?? raw?.kind
  if (kind !== 'schedule' && kind !== 'schedule_edit') return approval
  return {
    ...raw,
    ...(typeof raw?.description === 'string'
      ? { description: scheduleCardRu(raw.description) }
      : {}),
    ...(Array.isArray(raw?.jobs)
      ? {
          jobs: (raw.jobs as { summary?: unknown }[]).map((job) =>
            typeof job?.summary === 'string' ? { ...job, summary: jobRu(job.summary) } : job
          )
        }
      : {})
  } as T
}

/** An answer of the core that lists waiting cards: the snapshot of a chat, `approval.pending`. */
export function pendingApprovalsRu<T>(result: T): T {
  if (!result || typeof result !== 'object') return result
  const lists = result as { approvals?: unknown; prompts?: unknown }
  const said: Record<string, unknown> = {}
  for (const name of ['approvals', 'prompts'] as const) {
    const cards = lists[name]
    if (Array.isArray(cards) && cards.length > 0) said[name] = cards.map((card) => approvalRu(card))
  }
  return Object.keys(said).length > 0 ? ({ ...result, ...said } as T) : result
}
