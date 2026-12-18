// Does a command's text name a connected source folder (UR73, decision 0030)?
//
// Sources are read-only everywhere (N3). On this computer an agent from another machine works
// through a command line, which can write anywhere, so a command that names a source waits for
// the person. This is a check of TEXT, meant for what an ordinary model writes; it does not catch
// a path put together by a script or a name Windows made up itself (`НОРМЫ~1`). That limit is
// stated in docs/THREAT_MODEL.md. An extra question costs a click, a missed one costs a document,
// so every doubt is settled as «names it».
//
// The shell here is Git Bash, and one folder has many spellings: `D:\Нормы`, `D:/Нормы`,
// `/d/Нормы`, `"/d/Нормы"`, `/d/My\ Docs`, `~/Нормы`, `-oD:\Нормы`. Which of them a character
// means (is `\(` an escape or a separator? does a quote join or divide?) depends on who reads the
// text, so a text is brought to several canonical forms and each is searched.

/** What a quote becomes in the forms where it divides words. */
const MARK = '\u0001'
const NAME_CHARACTER = /[\p{L}\p{N}_-]/u
const WORD_START = `^|[\\s=:;(|&<>,{[@${MARK}]`

/** `name=` right before a path, its quote included. */
const ASSIGNED = new RegExp(`([\\p{L}_][\\p{L}\\p{N}_]*)\\s*=\\s*${MARK}?$`, 'u')
const WORD_BREAK = new RegExp(`[\\s;|&${MARK}]+`)

interface Form {
  text: string
  quote: '' | typeof MARK
}

const escaped = (text: string): string => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

function canonicalPath(path: string, quote: string): string {
  return path
    .normalize('NFC')
    .toLowerCase()
    .replace(/['"`]/g, quote)
    .replace(/\\+/g, '/')
    .replace(/\/{2,}/g, '/')
    .replace(/\/+$/, '')
}

/** `$NAME`, `${NAME}`, `%NAME%` and `$env:NAME` of the variables that hold one folder. */
function expandVariables(text: string, home: string, env: NodeJS.ProcessEnv): string {
  const folders = new Map<string, string>()
  for (const [name, value] of Object.entries(env)) {
    if (value && !value.includes(';') && /^(?:[a-z]:[\\/]|\\\\)/i.test(value)) {
      folders.set(name.toLowerCase(), value.toLowerCase())
    }
  }
  if (home !== '') {
    for (const name of ['home', 'userprofile', 'homepath']) folders.set(name, home.toLowerCase())
    folders.set('homedrive', '')
  }
  return text.replace(
    /%([\p{L}\p{N}_()]+)%|\$\{(?:env:)?([\p{L}\p{N}_()]+)\}|\$(?:env:)?([\p{L}_][\p{L}\p{N}_]*)/gu,
    (whole, percent?: string, braces?: string, plain?: string) =>
      folders.get(percent ?? braces ?? plain ?? '') ?? whole
  )
}

/** Drops `folder/..`, as long as there is one. *loose* — the folder's name may hold a space. */
function collapse(text: string, loose: boolean): string {
  const step = loose ? /\/(?!\.\.\/)[^/;|&\n]+\/\.\.(?=\/)/ : /\/(?!\.\.\/)[^/\s;|&]+\/\.\.(?=\/)/
  let next = text
  while (step.test(next)) next = next.replace(step, '')
  return next
}

/** Every spelling worth searching: lower case, `/`, drives as `d:/`. */
function canonicalForms(text: string, home: string, env: NodeJS.ProcessEnv): Form[] {
  const forms = new Map<string, Form>()
  const expanded = expandVariables(withBraces(text.normalize('NFC').toLowerCase()), home, env)
  for (const unescaped of [expanded, expanded.replace(/\\(?=[\s'"()&;$`!])/g, '')]) {
    for (const quote of ['', MARK] as const) {
      const plain = unescaped
        .replace(/['"`]/g, quote)
        .replace(
          new RegExp(`(${WORD_START})~(?=/|\\\\|$|\\s)`, 'g'),
          (_whole, before: string) => before + (home === '' ? '~' : home.toLowerCase())
        )
        .replace(/\\+/g, '/')
        .replace(/\/{2,}/g, '/')
        // `/d/…` is a drive only where a path starts.
        .replace(
          new RegExp(
            `(?<=${WORD_START})/(?:(?:cygdrive|mnt)/)?([a-z])(?=/|$|[\\s;&|)${MARK}])`,
            'gu'
          ),
          '$1:'
        )
        .replace(/\/\.(?=\/)/g, '')
      for (const loose of [false, true]) {
        const done = collapse(plain, loose)
        forms.set(quote + done, { quote, text: done })
      }
    }
  }
  return [...forms.values()]
}

/** *needle* as a whole name in *text*. *strictStart* — a letter right before it is another name. */
function holds(text: string, needle: string, strictStart: boolean): boolean {
  for (let at = text.indexOf(needle); at !== -1; at = text.indexOf(needle, at + 1)) {
    if (NAME_CHARACTER.test(text[at + needle.length] ?? '')) continue
    if (strictStart && at > 0 && /[\p{L}\p{N}_/-]/u.test(text[at - 1])) continue
    return true
  }
  return false
}

/** A full path, however it is glued to what stands before it (`-oD:\Нормы`, `r'D:\Нормы'`). */
function holdsPath(text: string, path: string): boolean {
  // A bare drive is two characters: `time:` is not `E:\`.
  if (/^[a-z]:$/.test(path)) return holds(text, path, true)
  return (
    holds(text, path, false) ||
    (/^[a-z]:\//.test(path) && holds(text, `/${path[0]}${path.slice(2)}`, false))
  )
}

/** Commands that can remove, move or rewrite what lies under the folder they are given. */
const DESTRUCTIVE =
  /(?<![\p{L}\p{N}_])(?:rm|rmdir|rd|del|erase|mv|move|ren|rename|unlink|shred|truncate|robocopy|rsync|icacls|attrib|chmod|chown|remove-item|move-item|rename-item|rmtree|removedirs|-delete|-exec|xargs|git(?:\s+-\S+(?:\s+[^\s-]\S*)?)*\s+(?:clean|checkout|reset|restore|stash))(?![\p{L}\p{N}_])/u

/** A destructive command that works on the folder it stands in: it names it by dots or not at all. */
const WORKS_HERE = new RegExp(
  `(?<![\\p{L}\\p{N}_])(?:find|xargs|git)(?=\\s)|(?<=[\\s${MARK}])\\.{1,2}/?(?=$|[\\s)${MARK}])`,
  'u'
)

/** `a/{b,c}` the way the shell reads it, put after the text: `a/b a/c`. */
function withBraces(text: string): string {
  const added: string[] = []
  const queue: string[] = text.match(/[^\s;|&]*\{[^{}\s;|&]*,[^{}\s;|&]*\}[^\s;|&]*/g) ?? []
  while (queue.length > 0 && added.length < 200) {
    const word = queue.shift() ?? ''
    const braces = /\{([^{}]*,[^{}]*)\}/.exec(word)
    if (!braces) {
      added.push(word)
      continue
    }
    for (const part of braces[1].split(',')) {
      queue.push(word.slice(0, braces.index) + part + word.slice(braces.index + braces[0].length))
    }
  }
  return added.length === 0 ? text : `${text}\n${added.join(' ')}`
}

/** `*`, `?`, `[…]` of the shell in one path segment. */
function globMatches(pattern: string, name: string): boolean {
  if (!/[*?[]/.test(pattern)) return false
  const source = pattern.replace(/\[[^\]/]+\]|[^]/gu, (part) => {
    if (part === '*') return '[^/]*'
    if (part === '?') return '[^/]'
    if (part.length < 3) return escaped(part)
    const set = part.slice(1, -1).replace(/^!/, '^')
    return `[${set.replace(/[\\[\]]/g, '\\$&')}]`
  })
  try {
    return new RegExp(`^${source}$`, 'u').test(name)
  } catch {
    return true
  }
}

/** `cd /d/Проекты/Другое && rm -rf ../*`: a destructive command that climbs from a folder under
 *  *parent* back to it and takes everything there, or what matches *name*. */
function climbsTo(text: string, parent: string, name: string): boolean {
  const climbs = text
    .split(/[;\n]|&&|\|\|/)
    .filter((part) => DESTRUCTIVE.test(part))
    .flatMap((part) => part.split(WORD_BREAK))
    .flatMap((word) => {
      const found = /^((?:\.\.\/)*\.\.)(?:\/([^/]*))?(?:\/|$)/.exec(word)
      if (!found) return []
      const target = found[2] ?? ''
      return target === '' || globMatches(target, name) ? [found[1].split('/').length] : []
    })
  if (climbs.length === 0) return false
  const highest = Math.max(...climbs)
  for (let at = text.indexOf(`${parent}/`); at !== -1; at = text.indexOf(`${parent}/`, at + 1)) {
    const below = text.slice(at + parent.length + 1).split(WORD_BREAK)[0]
    if (highest >= below.split('/').filter(Boolean).length) return true
  }
  return false
}

function names({ quote, text }: Form, folder: string, home: string): boolean {
  const path = canonicalPath(folder, quote)
  if (path === '') return false
  if (holdsPath(text, path)) return true

  const parts = path.split('/')
  for (let depth = 1; depth < parts.length; depth += 1) {
    const parent = parts.slice(0, depth).join('/')
    const rest = parts.slice(depth)
    // `../Нормы/a` from a folder beside the source.
    if (holds(text, `../${rest.join('/')}`, false)) return true
    if (parent === '') continue

    // The folder itself, not a longer path through it: `/d/Проекты/Другое/a` says nothing of
    // its neighbours.
    const drive = /^([a-z]):(.*)$/.exec(parent)
    const spellings =
      drive === null
        ? escaped(parent)
        : drive[2] === ''
          ? `(?<![\\p{L}\\p{N}_/-])${parent}`
          : `(?:${escaped(parent)}|/${drive[1]}${escaped(drive[2])})`
    const itself = new RegExp(`${spellings}/?(?=$|[\\s;|&)${MARK}])`, 'gu')
    const places = [...text.matchAll(itself)].map(({ index }) => index)
    const worksThere = parent === canonicalPath(home, quote) || places.length > 0
    // `${list[*]}` reads a variable, it is no pattern of file names.
    const words = text.replace(/\$\{[^}]*\}/g, '$').split(WORD_BREAK)
    const globbed = words.some((word) => {
      const at = word.indexOf(`${parent}/`)
      if (at === -1 && !worksThere) return false
      const tail = at === -1 ? word.replace(/^\.\//, '') : word.slice(at + parent.length + 1)
      return globMatches(tail.split('/')[0], rest[0])
    })
    if (globbed) return true
    if (!worksThere) {
      if (climbsTo(text, parent, rest[0])) return true
      continue
    }
    // The command works in a folder above the source: a name below it is enough.
    if (holds(text, rest.join('/'), true) || holds(text, `./${rest.join('/')}`, false)) return true
    if (!DESTRUCTIVE.test(text)) continue
    // Each command on its own: the core wraps every command in a script with an `mv` and an `rm`
    // of its own files, which say nothing of this folder.
    const commands = text.split(/[;\n]|&&|\|\|/).filter((part) => DESTRUCTIVE.test(part))
    if (
      commands.some(
        (part) => holds(part, rest[0], true) || part.search(itself) !== -1 || WORKS_HERE.test(part)
      )
    ) {
      return true
    }
    // The folder was put into a variable first: `p=/d/Проекты; rm -rf "$p"`.
    const assigned = places.flatMap((at) => ASSIGNED.exec(text.slice(0, at))?.[1] ?? [])
    const used = (name: string): RegExp =>
      new RegExp(`[$%]\\{?(?:env:)?${name}(?![\\p{L}\\p{N}_])`, 'u')
    if (assigned.some((name) => commands.some((part) => used(name).test(part)))) return true
  }
  return false
}

/** Every source folder *texts* name. A longer name that starts the same is another folder. */
export function namedSources(
  texts: readonly (null | string | undefined)[],
  sources: readonly string[],
  home: string,
  env: NodeJS.ProcessEnv = {}
): string[] {
  if (sources.length === 0) return []
  // One text: the folder a command starts in and the command itself are read together.
  // The card's own heading says where the command starts; that is not a folder it acts on.
  const whole = texts
    .filter((text): text is string => Boolean(text))
    .map((text) =>
      text.replace(/^(?:Run a command|Start a background command) in (.+?): /, 'cd $1\n')
    )
    .join('\n')
  const forms = canonicalForms(whole, home, env)
  return sources.filter((source) => forms.some((form) => names(form, source, home)))
}
