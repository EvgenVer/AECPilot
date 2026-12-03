// Сохранение наружу — сторона Electron (задача 3.27).
//
// Решения живут в `save-out-pure.ts`; здесь только то, что без Electron и без
// диска не проверить: показать диалог, дойти до файла, записать.
//
// ОДИН ПОРЯДОК ДЛЯ ВСЕХ ТРЁХ ГЛАГОЛОВ: сначала источник (и отказ, если он не
// проходит), потом диалог, и только потом запись. Диалог после проверки — это
// не мелочь: человек не должен выбирать место для файла, который ему всё равно
// не отдадут.

import * as fs from 'node:fs/promises'
import { Buffer } from 'node:buffer'
import { createWriteStream, rmSync } from 'node:fs'
import { basename, resolve } from 'node:path'
import { pipeline } from 'node:stream/promises'
import { BrowserWindow, dialog, net, type SaveDialogOptions } from 'electron'

import { checkBackupArchive, checkBackupArchiveSync } from './backup-archive-pure'
import { isInside, resolveArtifactPath, type ProjectRoots } from './artifact-files-pure'
import {
  classifySaveSource,
  fetchSaveImage,
  nameForSavedImage,
  planSaveDialog,
  safeFileName,
  type SaveDialogPlan,
  type SaveDialogRequest
} from './save-out-pure'
import { mainT } from './i18n'

export interface SaveOutcome {
  saved: boolean
  /** Человек закрыл диалог. Не ошибка — про отмену не сообщают. */
  canceled?: boolean
  path?: string
  error?: string
}

export function saveOutsideProject(): string {
  return mainT('saveOut.outsideProject')
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

async function askWhereToSave(
  window: BrowserWindow | undefined,
  plan: SaveDialogPlan
): Promise<string | null> {
  const options: SaveDialogOptions = {
    ...(plan.title === undefined ? {} : { title: plan.title }),
    ...(plan.filters === undefined ? {} : { filters: plan.filters }),
    defaultPath: plan.defaultPath,
    properties: ['createDirectory', 'showOverwriteConfirmation']
  }

  const result = window
    ? await dialog.showSaveDialog(window, options)
    : await dialog.showSaveDialog(options)

  return result.canceled || !result.filePath ? null : result.filePath
}

/** Спрашивает место и выполняет запись. Отмена — это `saved: false` без
 * `error`: вызывающая сторона донора показывает уведомление только на `true`,
 * а ошибку — только на исключении. */
async function writeWhereChosen(
  window: BrowserWindow | undefined,
  suggestedName: string,
  write: (target: string) => Promise<void>
): Promise<SaveOutcome> {
  const target = await askWhereToSave(window, { defaultPath: suggestedName })
  if (!target) return { saved: false, canceled: true }

  try {
    await write(target)
    return { saved: true, path: target }
  } catch (error: unknown) {
    return { saved: false, error: mainT('saveOut.writeFailed', messageOf(error)) }
  }
}

/** Доводит путь от модели до настоящего места на диске.
 *
 * Проверка двухслойная — ровно та же, что у `artifacts:preview`: лексическая
 * принадлежность проекту, затем `realpath`. Без второго слоя ссылка, лежащая
 * внутри проекта, вынесла бы наружу любой файл, на который она указывает. */
async function resolveInsideProject(
  projectRoot: ProjectRoots,
  value: unknown
): Promise<{ ok: true; path: string } | { ok: false; error: string }> {
  const resolved = resolveArtifactPath(projectRoot, value)
  if (!resolved.ok) return { ok: false, error: resolved.error }
  if (!resolved.insideProject) return { ok: false, error: saveOutsideProject() }

  try {
    const realPath = await fs.realpath(resolved.absPath)
    if (!isInside(projectRoot, realPath)) return { ok: false, error: saveOutsideProject() }

    const info = await fs.stat(realPath)
    if (!info.isFile()) return { ok: false, error: mainT('common.notAFileDot') }

    return { ok: true, path: realPath }
  } catch {
    return { ok: false, error: mainT('saveOut.fileGone') }
  }
}

/** Их `selectSavePath`: нативный диалог «сохранить как» сам по себе. Пишет по
 * выбранному пути не он, а тот, кто его позвал (экспорт профиля отдаёт путь
 * шлюзу, и архив собирает шлюз). */
export function selectSavePath(
  window: BrowserWindow | undefined,
  request: SaveDialogRequest | undefined
): Promise<string | null> {
  return askWhereToSave(window, planSaveDialog(request, 'untitled'))
}

/** T113: GET for `fetchSaveImage` through Electron's network stack — it goes through the
 * system proxy, as the window's own picture did (Node's fetch does not). `net.fetch` cannot
 * hand back a redirect (`redirect: 'manual'` cancels it), so this uses `net.request`: a
 * redirect comes back as a 3xx with its `location` and is NOT followed here —
 * `fetchSaveImage` checks the next address before asking for it. No cookies are sent. */
function electronGet(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  return new Promise<Response>((resolveResponse, reject) => {
    const request = net.request({
      url: String(input),
      redirect: 'manual',
      useSessionCookies: false
    })
    const signal = init?.signal
    const abort = (): void => {
      request.abort()
      reject(signal?.reason ?? new Error('aborted'))
    }
    if (signal?.aborted) return abort()
    signal?.addEventListener('abort', abort, { once: true })

    request.on('redirect', (status, _method, redirectUrl) => {
      request.abort()
      resolveResponse(new Response(null, { status, headers: { location: redirectUrl } }))
    })
    request.on('response', (message) => {
      const headers = new Headers()
      for (const [name, value] of Object.entries(message.headers)) {
        for (const one of Array.isArray(value) ? value : [value]) headers.append(name, one)
      }
      const body = new ReadableStream<Uint8Array>({
        start(controller) {
          message.on('data', (chunk: Buffer) => controller.enqueue(new Uint8Array(chunk)))
          message.on('end', () => controller.close())
          message.on('error', (error: Error) => controller.error(error))
        },
        cancel() {
          request.abort()
        }
      })
      const status = message.statusCode
      resolveResponse(
        new Response(status === 204 || status === 304 ? null : body, { status, headers })
      )
    })
    request.on('error', (error) => reject(error))
    request.end()
  })
}

/** Их `saveImageFromUrl`: кнопка «сохранить» у картинки в ленте, в результате
 * инструмента и в лупе скрепки. `source` — это `src` того самого `<img>`. */
export async function saveImageOut(
  window: BrowserWindow | undefined,
  projectRoot: ProjectRoots,
  source: unknown
): Promise<SaveOutcome> {
  const classified = classifySaveSource(source)

  if (classified.kind === 'refused') return { saved: false, error: classified.error }

  // T113: a GitHub picture the window shows — downloaded before the dialog, so a refusal
  // comes before the person picks a place.
  if (classified.kind === 'remote') {
    const fetched = await fetchSaveImage(classified.url, electronGet)
    if (!fetched.ok) return { saved: false, error: fetched.error }
    const name = nameForSavedImage(classified.suggestedName, fetched.extension)
    return writeWhereChosen(window, name, async (target) => {
      await fs.writeFile(target, fetched.bytes)
    })
  }

  if (classified.kind === 'bytes') {
    const bytes = Buffer.from(classified.base64, 'base64')
    if (bytes.byteLength === 0) return { saved: false, error: mainT('saveOut.imageEmpty') }

    return writeWhereChosen(window, classified.suggestedName, async (target) => {
      await fs.writeFile(target, bytes)
    })
  }

  const resolved = await resolveInsideProject(projectRoot, classified.value)
  if (!resolved.ok) return { saved: false, error: resolved.error }

  return writeWhereChosen(
    window,
    safeFileName(resolved.path, classified.suggestedName),
    async (target) => {
      await fs.copyFile(resolved.path, target)
    }
  )
}

/** Их `saveGatewayFile`: файл, который сделал агент, — наружу.
 *
 * `profile` из их запроса здесь не при чём: профиль выбирает, К КАКОМУ шлюзу
 * обращаться, а шлюз у нас один и запущен этим же приложением. Когда появится
 * удалённый режим (задача 3.13b), файл будет лежать на чужой машине, и та
 * ветка — не копирование, а выкачивание через соединение; её и добавит 3.13b. */
export async function saveFileOut(
  window: BrowserWindow | undefined,
  projectRoot: ProjectRoots,
  payload: { path?: unknown; suggestedName?: unknown }
): Promise<SaveOutcome> {
  const resolved = await resolveInsideProject(projectRoot, payload.path)
  if (!resolved.ok) return { saved: false, error: resolved.error }

  const fallback = safeFileName(resolved.path, 'untitled')

  return writeWhereChosen(window, safeFileName(payload.suggestedName, fallback), async (target) => {
    await fs.copyFile(resolved.path, target)
  })
}

/** Task T90 (UR57): copies a backup archive the core wrote to the place the person picks, then
 * removes the archive from the core's home whatever the answer, so a plain-text copy of the
 * profile's keys does not stay behind in it. Which archive is allowed is `checkBackupArchive`
 * (`backup-archive-pure.ts`); the caller also accepts only an archive a backup of this run
 * wrote. The check runs again after the dialog (minutes may pass) and the copy reads from the
 * handle opened by that check, so the file cannot be swapped between check and copy. */
export async function saveBackupOut(
  window: BrowserWindow | undefined,
  hermesHome: string,
  archive: unknown
): Promise<SaveOutcome> {
  const refused = (reason: string): SaveOutcome => {
    console.warn(`aecpilot: backup save refused (${reason})`)
    return { saved: false, error: mainT('saveOut.backupRefused') }
  }

  const first = await checkBackupArchive(hermesHome, archive)
  if (!first.ok) return refused(first.reason)

  try {
    const suggested = basename(first.path).replace(/^hermes-backup-/, 'aecpilot-backup-')
    const target = await askWhereToSave(window, { defaultPath: suggested })
    if (!target) return { saved: false, canceled: true }
    if (resolve(target).toLowerCase() === first.path.toLowerCase())
      return refused('target is the source')

    const again = await checkBackupArchive(hermesHome, archive)
    if (!again.ok || again.path !== first.path) return refused('the archive changed')

    const source = await fs.open(again.path, 'r')
    try {
      if (!(await source.stat()).isFile()) return refused('not a file')
      await pipeline(source.createReadStream({ autoClose: false }), createWriteStream(target))
      return { saved: true, path: target }
    } catch (error: unknown) {
      return { saved: false, error: mainT('saveOut.writeFailed', messageOf(error)) }
    } finally {
      await source.close()
    }
  } finally {
    await fs.rm(first.path, { force: true }).catch(() => undefined)
  }
}

/** Task T90: at quit, the archives backups of this run wrote and nobody saved are deleted from
 * the core's home — each only after the same check, never by a path alone. */
export function discardBackups(hermesHome: string, archives: Set<string>): void {
  for (const archive of archives) {
    // Full review 2026-12-02 (L6): the full check, not the name alone — the path came
    // from the core's answer.
    const checked = checkBackupArchiveSync(hermesHome, archive)
    if (checked.ok) rmSync(checked.path, { force: true })
  }
  archives.clear()
}
