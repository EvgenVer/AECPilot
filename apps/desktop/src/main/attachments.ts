// Task 4D-15: files dropped into the chat composer.
//
// The record this came from asked to wire the core's `input.detect_drop`. That
// turned out to be the wrong mechanism, and the reason is worth writing down:
// `input.detect_drop` exists for a TERMINAL, where a dropped file arrives as
// pasted text that somebody has to parse back into a path. A window receives a
// real `DataTransfer` with the bytes in hand, and the donor's composer already
// carries a full drop engine for exactly that (`use-composer-drop.ts`) — it
// even splits in-app drags (inline `@file:` refs) from OS drops (uploads).
//
// What was actually missing is two bridge members that engine calls and our
// shim never served: `saveImageBuffer` and `readFileDataUrl`. Both live here.
//
// `readFileDataUrl` is the interesting one. Served naively it is an
// arbitrary-file read primitive handed to the window — the same thing task
// 4D-11 had just taken away on the write side, given back on the read side. So
// it is scoped: it reads only files inside the attachments directory, i.e.
// only what the renderer itself just saved through `saveImageBuffer`. That
// covers the whole drop flow by construction, because an OS drop always
// carries its bytes (`partitionDroppedFiles`: a candidate with no `file` is an
// in-app drag, and those become inline refs, never attachments).

import { randomUUID } from 'node:crypto'
import * as fs from 'node:fs/promises'
import * as path from 'node:path'
import { MAX_ATTACHMENT_BYTES } from '../shared/attachment-limits'
import { mainT } from './i18n'

/** Extensions we will write. Anything else becomes `.bin`: the extension ends
 * up in a filename on the user's disk, and a renderer choosing it freely could
 * choose `.exe` — harmless where it lands, but not a decision the window gets
 * to make.
 *
 * `html` добавлен задачей 3E.26 и картинкой не является. Их кнопка «открыть
 * предпросмотр в браузере» на ветке с содержимым сначала просит записать его
 * файлом (`saveImageBuffer(bytes, '.html')`) и лишь потом открывает `file://`;
 * с расширением `.bin` браузер такой файл СКАЧАЛ БЫ, а не показал. Что этим
 * ослаблено — сказано словами в SPEC UR22 и в `preview-external-pure.ts`. */
const ALLOWED_EXTENSIONS = new Set(['png', 'jpg', 'jpeg', 'gif', 'webp', 'bmp', 'svg', 'html'])

/** Data-URL media types, by the extension we wrote. */
const MEDIA_TYPES: Record<string, string> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
  webp: 'image/webp',
  bmp: 'image/bmp',
  svg: 'image/svg+xml',
  html: 'text/html',
  bin: 'application/octet-stream'
}

/** Refuse a file large enough that turning it into a base64 data URL would
 * cost more memory than a chat attachment is worth (base64 is 4/3 of the
 * bytes, and the string is built whole). */
export { MAX_ATTACHMENT_BYTES }

export function normalizeExtension(raw: unknown): string {
  const value = typeof raw === 'string' ? raw.trim().toLowerCase().replace(/^\./, '') : ''
  return ALLOWED_EXTENSIONS.has(value) ? value : 'bin'
}

/** Whether `candidate` is a file directly inside `dir`. Compared on resolved
 * paths, and only one level deep — `..` cannot climb out of a directory it is
 * not allowed to nest under either. */
export function isInsideAttachmentsDir(dir: string, candidate: string): boolean {
  const root = path.resolve(dir)
  const target = path.resolve(candidate)
  return path.dirname(target) === root && target !== root
}

export function mediaTypeFor(filePath: string): string {
  const ext = path.extname(filePath).slice(1).toLowerCase()
  return MEDIA_TYPES[ext] ?? MEDIA_TYPES.bin
}

/** Writes dropped/pasted bytes into `dir` and returns the file's path. */
export async function saveAttachment(
  dir: string,
  bytes: Uint8Array,
  extension: unknown
): Promise<string> {
  if (bytes.byteLength === 0) throw new Error(mainT('attach.empty'))
  if (bytes.byteLength > MAX_ATTACHMENT_BYTES) throw new Error(mainT('attach.tooLarge'))
  await fs.mkdir(dir, { recursive: true })
  const target = path.join(dir, `${randomUUID()}.${normalizeExtension(extension)}`)
  await fs.writeFile(target, bytes)
  return target
}

// Owner's remark 2026-12-21: a file dropped into the chat («Вопросы.txt», a `.docx`) was
// refused with «Could not attach». The donor's composer stages a dropped file through
// `stageFileForAttach`, which we did not serve, so only pictures (sent as bytes) got through.
// The bridge now answers with the file's own path when it has one; this is for a drop that
// has none on this computer (a file dragged out of a mail client) and for the core on another
// machine, where the bytes travel anyway. The copy keeps the person's file name — the agent
// reads it — in a folder of its own, so two drops of one name never meet.

/** Extensions Windows runs on a double click; a copy of such a file gets `.bin` after it. */
const RUNNABLE = new Set([
  'exe',
  'com',
  'bat',
  'cmd',
  'msi',
  'msp',
  'scr',
  'pif',
  'cpl',
  'lnk',
  'url',
  'hta',
  'jar',
  'js',
  'jse',
  'vbs',
  'vbe',
  'wsf',
  'wsh',
  'ps1',
  'psm1',
  'reg',
  'appref-ms',
  'application',
  // Review 2026-12-21: more of what Windows opens with a handler on a double click.
  'msc',
  'chm',
  'scf',
  'inf',
  'dll',
  'sys',
  'vb',
  'ws',
  'psd1',
  'ps1xml',
  'diagcab',
  'settingcontent-ms',
  'library-ms',
  'search-ms'
])
/** Names Windows keeps for devices: `CON`, `NUL.txt` open the device, not a file. */
const DEVICE_NAME = /^(?:con|prn|aux|nul|com[0-9¹²³]|lpt[0-9¹²³])(?:\.|$)/i
const DROPS = 'drops'
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/** A file name the window named, made safe for this disk: its last segment only, Windows'
 *  forbidden characters replaced, a runnable extension disarmed. */
export function safeDropName(raw: unknown): string {
  const last = (typeof raw === 'string' ? raw : '').split(/[\\/]/).pop() ?? ''
  // eslint-disable-next-line no-control-regex -- deliberate: control characters are never part of a name
  let name = last.replace(/[<>:"|?*\x00-\x1f]/g, '_').replace(/^[\s.]+|[\s.]+$/g, '')
  if (name.length > 120) name = name.slice(name.length - 120)
  if (name === '') return 'file'
  if (DEVICE_NAME.test(name)) name = `_${name}`
  const ext = path.extname(name).slice(1).toLowerCase()
  return RUNNABLE.has(ext) ? `${name}.bin` : name
}

/** Writes the bytes of a dropped file to `<dir>/drops/<uuid>/<its name>`. */
export async function saveDroppedFile(
  dir: string,
  bytes: Uint8Array,
  name: unknown
): Promise<string> {
  if (bytes.byteLength === 0) throw new Error(mainT('attach.empty'))
  if (bytes.byteLength > MAX_ATTACHMENT_BYTES) throw new Error(mainT('attach.tooLarge'))
  const folder = path.join(dir, DROPS, randomUUID())
  await fs.mkdir(folder, { recursive: true })
  const target = path.join(folder, safeDropName(name))
  await fs.writeFile(target, bytes)
  return target
}

/** Removes copies of dropped files older than `maxAgeMs` (review 2026-12-21: nothing else
 *  ever deletes them). A copy is needed only until its message is sent — the core keeps its
 *  own — so a week is generous. Only folders `saveDroppedFile` makes are touched. */
export async function pruneDroppedCopies(
  dir: string,
  maxAgeMs: number,
  now = Date.now()
): Promise<number> {
  const root = path.join(dir, DROPS)
  let removed = 0
  let entries: string[]
  try {
    entries = await fs.readdir(root)
  } catch {
    return 0
  }
  for (const entry of entries) {
    if (!UUID.test(entry)) continue
    const folder = path.join(root, entry)
    try {
      const info = await fs.stat(folder)
      if (!info.isDirectory() || now - info.mtimeMs < maxAgeMs) continue
      await fs.rm(folder, { recursive: true, force: true })
      removed += 1
    } catch {
      // A folder in use or already gone stays for the next start.
    }
  }
  return removed
}

/** Whether `candidate` is exactly a copy `saveDroppedFile` writes: `<dir>/drops/<uuid>/<name>`. */
export function isDroppedCopy(dir: string, candidate: string): boolean {
  const rel = path.relative(path.join(path.resolve(dir), DROPS), path.resolve(candidate))
  const parts = rel.split(/[\\/]/)
  return !path.isAbsolute(rel) && parts.length === 2 && UUID.test(parts[0]) && parts[1] !== '..'
}

/** Reads a file as a data URL. Only what the person, not the window, has opened to the
 * program: a file `saveAttachment` wrote here (a drop, the clipboard), or one
 * `openedByUser` admits — picked in a dialog of main (task 3.13b) or lying in the open
 * project or its sources (T138, `media-read-pure.ts`: the pictures the agent makes).
 *
 * Picked files are read because with the core on another machine a path of this one means
 * nothing there and the attachment travels as bytes. This is still no general reader of
 * files for the window. The size is checked before the bytes are read: the path may name
 * a file of any size. */
export async function readAttachmentDataUrl(
  dir: string,
  filePath: string,
  openedByUser: (candidate: string) => boolean = () => false
): Promise<string> {
  if (
    !isInsideAttachmentsDir(dir, filePath) &&
    !isDroppedCopy(dir, filePath) &&
    !openedByUser(filePath)
  ) {
    throw new Error(mainT('attach.readForbidden'))
  }
  if ((await fs.stat(filePath)).size > MAX_ATTACHMENT_BYTES) {
    throw new Error(mainT('attach.tooLarge'))
  }
  const bytes = await fs.readFile(filePath)
  if (bytes.byteLength > MAX_ATTACHMENT_BYTES) throw new Error(mainT('attach.tooLarge'))
  return `data:${mediaTypeFor(filePath)};base64,${bytes.toString('base64')}`
}
