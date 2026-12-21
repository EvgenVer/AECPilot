// Task T139: what «Библиотека» (the former «Артефакты») lists from a chat of ours.
//
// The donor's collector reads English answers on POSIX paths: a file counts when its line says
// «saved to», the path has no spaces and starts with `/`, and the name is cut out of it with
// `new URL()`. The agent here answers in Russian, its files sit on a Windows disk and are named
// `График РД — 1.xlsx`; most of them never reached the list, and the rest were shown as
// `%D0%93…`. This step runs after theirs (registered in `artifact-utils.ts`): it adds the files
// an answer links to or names as made, and puts the readable name back.

import type { ArtifactRecord } from '../../donor/app/artifacts/artifact-utils'

import { absoluteFrom } from '../viewers/document-link-pure'
import { IMAGE_FILE, namedFile } from '../viewers/file-kinds-pure'
import { mediaLinePaths } from '../viewers/media-path-pure'

/** A link or an embedded image; the address may hold spaces and one pair of brackets. */
const LINK = /\[[^\]\n]*\]\(<?((?:[^()<>\n]|\([^()\n]*\))+)>?(?:\s+"[^"\n]*")?\)/g
const CODE = /`([^`\n]+)`/g
/** A file in `code` is a result only when its line says it was made. */
const MADE =
  /созда|сохран|запис|сформир|подготов|выгру|собра|построи|обнов|готов|сдела|save|creat|writ|wrote|generat|export/i
const FAILED = /не удал|не смог|не получил|ошибк|не созда|не сохран|fail|error|could not|couldn.t/i

export interface LibraryChat {
  cwd?: string | null
  id: string
  profile?: string
}
export interface LibraryMessage {
  content?: unknown
  role: string
  text?: unknown
  timestamp?: number | null
}

function pathOf(raw: string): string {
  let path = raw.trim()
  const wrapped = /^#(?:media|preview)[:/](.*)$/.exec(path)
  if (wrapped) path = wrapped[1]
  try {
    path = decodeURIComponent(path)
  } catch {
    // Not an encoded address: the name itself holds a `%`.
  }
  return path.replace(/^file:\/\/\/?(?=[a-z]:)/i, '')
}

/** Absolute path of a file an answer names, or null: an address, or a file with no folder to
 *  look in. */
function fileOf(raw: string, cwd: string | null | undefined): string | null {
  if (/^[a-z][a-z0-9+.-]+:/i.test(raw.trim()) && !/^file:/i.test(raw.trim())) return null
  const path = namedFile(pathOf(raw))
  if (!path) return null
  const absolute = absoluteFrom(cwd, path)
  return /^(?:[a-z]:[\\/]|[\\/])/i.test(absolute) ? absolute : null
}

export function filesInAnswer(text: string, cwd: string | null | undefined): string[] {
  const found: string[] = []
  const add = (raw: string): void => {
    const file = fileOf(raw, cwd)
    if (file && !found.includes(file)) found.push(file)
  }
  // A `MEDIA:` line names its file whole, spaces included (owner's remark 2026-12-21).
  for (const path of mediaLinePaths(text)) add(path)
  for (const match of text.matchAll(LINK)) add(match[1])
  for (const line of text.split('\n')) {
    if (MADE.test(line) && !FAILED.test(line))
      for (const match of line.matchAll(CODE)) add(match[1])
  }
  return found
}

const nameOf = (path: string): string => path.split(/[\\/]/).filter(Boolean).pop() ?? path
const isLocal = (value: string): boolean => /^(?:[a-z]:[\\/]|\\\\)/i.test(value)

export function withProjectFiles(
  records: readonly ArtifactRecord[],
  chat: LibraryChat,
  messages: readonly LibraryMessage[],
  tools: {
    /** The donor's identity of a file and its address for opening. */
    href: (path: string) => string
    identity: (path: string) => string
    title: string
  }
): ArtifactRecord[] {
  // The donor keeps `./workspace/a.png` as it was written; the same file named in full by
  // another line would be a second record.
  const list: ArtifactRecord[] = []
  const known = new Set<string>()
  // The donor's parser cuts a `MEDIA:` path at its first space when the extension is not on
  // its list (drawings); the start it keeps is a folder, not a file of the chat.
  const whole = messages.flatMap((message) =>
    message.role === 'assistant'
      ? [message.content, message.text].flatMap((one) =>
          typeof one === 'string' ? mediaLinePaths(one) : []
        )
      : []
  )
  for (const record of records) {
    if (whole.some((path) => path.startsWith(`${record.value} `))) continue
    const value = /^\.{1,2}[\\/]/.test(record.value)
      ? (fileOf(record.value, chat.cwd) ?? record.value)
      : record.value
    const one = !isLocal(value)
      ? record
      : value === record.value
        ? { ...record, label: nameOf(value) }
        : {
            ...record,
            href: tools.href(value),
            id: `${chat.id}:${tools.identity(value)}`,
            label: nameOf(value),
            value
          }
    if (known.has(one.id)) continue
    known.add(one.id)
    list.push(one)
  }
  for (const message of messages) {
    if (message.role !== 'assistant') continue
    const text = [message.content, message.text].find(
      (one) => typeof one === 'string' && one.trim()
    )
    if (typeof text !== 'string') continue
    for (const value of filesInAnswer(text, chat.cwd)) {
      const id = `${chat.id}:${tools.identity(value)}`
      if (known.has(id)) continue
      known.add(id)
      const at = message.timestamp ?? 0
      list.push({
        href: tools.href(value),
        id,
        kind: IMAGE_FILE.test(value) ? 'image' : 'file',
        label: nameOf(value),
        profile: chat.profile,
        sessionId: chat.id,
        sessionTitle: tools.title,
        // Stored times are in seconds, live ones in milliseconds.
        timestamp: at > 0 ? (at < 10_000_000_000 ? at * 1000 : at) : Date.now(),
        value
      })
    }
  }
  return list
}
