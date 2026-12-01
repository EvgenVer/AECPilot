// Сохранение наружу — решения без Electron (задача 3.27).
//
// ЧТО УХОДИТ НАРУЖУ. Три вещи: картинка, которую человек видит в ленте или в
// скрепке; картинка из буфера обмена; файл, который сделал агент. Общее у них
// одно — КУДА писать, решает человек в нативном диалоге, и этот путь рендерер
// не называет никогда. Поэтому проверка пути здесь не про назначение, а про
// ИСТОЧНИК: адрес картинки в ленте пишет модель, и он не должен превращаться в
// право прочитать любой файл на диске.
//
// ГРАНИЦА ПО СХЕМЕ.
//   data:   — байты уже в окне; записать их на диск не открывает ничего нового.
//   путь    — файл; проходит ту же двухслойную проверку принадлежности проекту,
//             что и предпросмотр артефактов (`resolveArtifactPath` + `realpath`
//             у вызывающего), потому что это ровно та же строка от модели.
//   http(s) — ОТКАЗ. Это ссылка, а ссылки уходят в браузер через
//             `decideExternalLink`. Скачивание в главном процессе дало бы окну
//             сетевой канал в обход собственного CSP приложения — того самого,
//             который удалённые картинки в ленте и не показывает (замер: при
//             `default-src 'self'` и `<img src="https://…">` браузер отвечает
//             `error`, картинка не грузится).
//             КРОМЕ хостов, которые CSP окна сам пускает в `img-src` (GitHub, задача
//             T109): такую картинку человек уже видит, и «Сохранить» её скачивает
//             (T113). Список — `SAVE_IMAGE_HOSTS`, тест держит его равным CSP; только
//             https, без логина и порта в адресе, и каждый переход — с тех же хостов.
//   прочее  — отказ с именем схемы, чтобы это читалось как отказ, а не как сбой.

import { cleanFilters } from './select-paths-pure'
import { mainT } from './i18n'

/** Их форма запроса к нативному диалогу сохранения (`selectSavePath`,
 * `donor/global.d.ts`). */
export interface SaveDialogRequest {
  title?: unknown
  defaultPath?: unknown
  filters?: unknown
}

export interface SaveDialogPlan {
  title?: string
  /** Только ИМЯ файла, без папки — см. `planSaveDialog`. */
  defaultPath: string
  filters?: Array<{ name: string; extensions: string[] }>
}

export type SaveSource =
  | { kind: 'bytes'; base64: string; suggestedName: string }
  | { kind: 'path'; value: string; suggestedName: string }
  | { kind: 'remote'; url: string; suggestedName: string }
  | { kind: 'refused'; error: string }

/** Хосты картинок, которые окно показывает (`img-src` в `renderer/index.html`, T109), —
 * и только с них «Сохранить» скачивает (T113). `*.` — любой поддомен. */
export const SAVE_IMAGE_HOSTS: readonly string[] = [
  'github.com',
  'raw.githubusercontent.com',
  '*.githubusercontent.com'
]

/** Адрес картинки, которую можно скачать для сохранения: https, хост из
 * `SAVE_IMAGE_HOSTS`, без логина и без порта. Проверяется и каждый переход. */
export function isSaveImageUrl(raw: string): boolean {
  let url: URL
  try {
    url = new URL(raw)
  } catch {
    return false
  }
  if (url.protocol !== 'https:' || url.username !== '' || url.password !== '' || url.port !== '')
    return false
  const host = url.hostname.toLowerCase()
  return SAVE_IMAGE_HOSTS.some((allowed) =>
    allowed.startsWith('*.') ? host.endsWith(allowed.slice(1)) : host === allowed
  )
}

export function saveRemoteRefused(): string {
  return mainT('saveOut.remoteRefused')
}

/** Сколько символов имени файла показывать в диалоге. Не ограничение файловой
 * системы, а защита от строки на 4000 символов из ответа модели. */
const MAX_NAME_LENGTH = 120

const EXTENSION_BY_MEDIA_TYPE: Record<string, string> = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/gif': 'gif',
  'image/webp': 'webp',
  'image/bmp': 'bmp',
  'image/svg+xml': 'svg',
  'image/tiff': 'tiff',
  'image/avif': 'avif',
  'image/x-icon': 'ico',
  'image/vnd.microsoft.icon': 'ico'
}

/** Расширение по типу содержимого. Неизвестный тип не превращается в `.png`:
 * подпись расширения должна соответствовать байтам, иначе двойной щелчок
 * откроет файл не тем, чем надо. */
export function extensionForMediaType(mediaType: string): string {
  const type = mediaType.trim().toLowerCase()
  const known = EXTENSION_BY_MEDIA_TYPE[type]
  if (known) return known

  const subtype = (type.split('/')[1] ?? '')
    .replace(/^x-/, '')
    .replace(/\+.*$/, '')
    .replace(/[^a-z0-9]/g, '')

  return subtype === '' ? 'bin' : subtype
}

/** Имя файла для подстановки в диалог. Приходит из рендерера, поэтому от него
 * остаётся ровно имя: последний сегмент пути (папку выбирает человек, а не
 * окно), без управляющих символов и без знаков, которые Windows в имени не
 * принимает. */
export function safeFileName(raw: unknown, fallback: string): string {
  const segments = (typeof raw === 'string' ? raw : '')
    .split(/[\\/]+/)
    .filter((part) => part !== '')

  const cleaned = (segments.pop() ?? '')
    // eslint-disable-next-line no-control-regex -- намеренно: управляющий символ в имени файла не бывает законным
    .replace(/[\x00-\x1f]/g, '')
    .replace(/[<>:"|?*]/g, '')
    .trim()
    .slice(0, MAX_NAME_LENGTH)
    // Точка и пробел в конце имени: Windows молча их отбрасывает, и файл
    // оказывается не там, где его назвали.
    .replace(/[. ]+$/, '')

  return cleaned === '' ? fallback : cleaned
}

const DATA_URL_RE = /^data:([^,;]*)((?:;[^,;]*)*),([\s\S]*)$/i

/** Разбирает `data:`-адрес. Только base64: текстовый (percent-encoded) вариант
 * картинкой не бывает, и принимать его значило бы писать на диск то, чем в
 * ленте показали что-то другое. */
export function readDataUrl(raw: string): { mediaType: string; base64: string } | null {
  const match = DATA_URL_RE.exec(raw)
  if (!match) return null
  if (!/;base64/i.test(match[2] ?? '')) return null

  const base64 = (match[3] ?? '').trim()
  if (base64 === '' || !/^[A-Za-z0-9+/=\s]+$/.test(base64)) return null

  return { mediaType: (match[1] || 'application/octet-stream').toLowerCase(), base64 }
}

function decodedName(value: string): string {
  try {
    return decodeURIComponent(value)
  } catch {
    return value
  }
}

/** Куда ведёт адрес картинки из ленты — см. «ГРАНИЦА ПО СХЕМЕ» в шапке. */
export function classifySaveSource(raw: unknown): SaveSource {
  if (typeof raw !== 'string' || raw.trim() === '') {
    return { kind: 'refused', error: mainT('saveOut.noAddress') }
  }

  const value = raw.trim()
  // eslint-disable-next-line no-control-regex -- намеренно: то же правило, что в resolveArtifactPath
  if (/[\x00-\x1f]/.test(value)) {
    return { kind: 'refused', error: mainT('saveOut.controlChars') }
  }

  if (/^data:/i.test(value)) {
    const parsed = readDataUrl(value)
    if (!parsed) {
      return { kind: 'refused', error: mainT('saveOut.brokenDataUrl') }
    }
    return {
      kind: 'bytes',
      base64: parsed.base64,
      suggestedName: `image.${extensionForMediaType(parsed.mediaType)}`
    }
  }

  if (/^https?:/i.test(value)) {
    if (!isSaveImageUrl(value)) return { kind: 'refused', error: saveRemoteRefused() }
    const lastSegment = new URL(value).pathname.split('/').filter(Boolean).pop() ?? ''
    return {
      kind: 'remote',
      url: value,
      suggestedName: safeFileName(decodedName(lastSegment), 'image')
    }
  }

  const scheme = /^([a-z][a-z0-9+.-]*):/i.exec(value)?.[1]?.toLowerCase()
  if (scheme !== undefined && scheme !== 'file') {
    return { kind: 'refused', error: mainT('saveOut.schemeRefused', scheme) }
  }

  return { kind: 'path', value, suggestedName: safeFileName(decodedName(value), 'image') }
}

/** План диалога сохранения. `defaultPath` намеренно урезан до ИМЕНИ: папку
 * выбирает человек в диалоге, и рендерер не должен уметь подставить туда
 * `C:\Windows\System32\…`, даже если человек потом подтвердит. */
export function planSaveDialog(
  request: SaveDialogRequest | undefined,
  fallbackName: string
): SaveDialogPlan {
  const plan: SaveDialogPlan = { defaultPath: safeFileName(request?.defaultPath, fallbackName) }

  if (typeof request?.title === 'string' && request.title !== '') plan.title = request.title

  const filters = cleanFilters(request?.filters)
  if (filters) plan.filters = filters

  return plan
}

/** Самая большая картинка, которую «Сохранить» скачивает (T113). */
export const SAVE_IMAGE_MAX_BYTES = 25 * 1024 * 1024
const SAVE_IMAGE_MAX_HOPS = 5
const SAVE_IMAGE_TIMEOUT_MS = 30_000

export type FetchedImage =
  { ok: true; bytes: Buffer; extension: string } | { ok: false; error: string }

/** Скачивает картинку с `SAVE_IMAGE_HOSTS` (T113). Переходы ведёт сама: каждый адрес
 * цепочки проверяется тем же правилом, чтобы GitHub не увёл запрос на чужой хост.
 * Ответ должен быть картинкой (`image/*`) не больше `maxBytes`. */
export async function fetchSaveImage(
  url: string,
  fetchImpl: typeof fetch,
  maxBytes = SAVE_IMAGE_MAX_BYTES
): Promise<FetchedImage> {
  let target = url
  for (let hop = 0; hop <= SAVE_IMAGE_MAX_HOPS; hop += 1) {
    if (!isSaveImageUrl(target)) return { ok: false, error: saveRemoteRefused() }

    let response: Response
    try {
      response = await fetchImpl(target, {
        redirect: 'manual',
        signal: AbortSignal.timeout(SAVE_IMAGE_TIMEOUT_MS)
      })
    } catch (error: unknown) {
      return {
        ok: false,
        error: mainT(
          'saveOut.downloadFailed',
          error instanceof Error ? error.message : String(error)
        )
      }
    }

    if (response.status >= 300 && response.status < 400) {
      const location = response.headers.get('location')
      await response.body?.cancel().catch(() => undefined)
      if (!location) {
        return { ok: false, error: mainT('saveOut.downloadFailed', `HTTP ${response.status}`) }
      }
      try {
        target = new URL(location, target).toString()
      } catch {
        return { ok: false, error: mainT('saveOut.downloadFailed', 'bad redirect') }
      }
      continue
    }
    if (!response.ok) {
      await response.body?.cancel().catch(() => undefined)
      return { ok: false, error: mainT('saveOut.downloadFailed', `HTTP ${response.status}`) }
    }

    const mediaType = (response.headers.get('content-type') ?? '').split(';')[0].trim()
    if (!mediaType.toLowerCase().startsWith('image/')) {
      await response.body?.cancel().catch(() => undefined)
      return { ok: false, error: mainT('saveOut.notAnImage') }
    }
    const declared = Number(response.headers.get('content-length') ?? '0')
    if (declared > maxBytes) {
      await response.body?.cancel().catch(() => undefined)
      return { ok: false, error: mainT('saveOut.imageTooLarge') }
    }
    // Read by chunks and stop at the limit: `content-length` may be missing (chunked) or
    // count compressed bytes, so the whole body must never be held before the check.
    const chunks: Uint8Array[] = []
    let total = 0
    const reader = response.body?.getReader()
    try {
      for (;;) {
        const chunk = reader ? await reader.read() : { done: true as const, value: undefined }
        if (chunk.done) break
        total += chunk.value.byteLength
        if (total > maxBytes) {
          await reader?.cancel().catch(() => undefined)
          return { ok: false, error: mainT('saveOut.imageTooLarge') }
        }
        chunks.push(chunk.value)
      }
    } catch (error: unknown) {
      return {
        ok: false,
        error: mainT(
          'saveOut.downloadFailed',
          error instanceof Error ? error.message : String(error)
        )
      }
    }
    if (total === 0) return { ok: false, error: mainT('saveOut.imageEmpty') }

    return { ok: true, bytes: Buffer.concat(chunks), extension: extensionForMediaType(mediaType) }
  }
  return { ok: false, error: mainT('saveOut.downloadFailed', 'too many redirects') }
}

/** Имя сохраняемой картинки с расширением её настоящего типа (T113): адрес может
 * кончаться на `.html`, а отдана картинка — расширение берётся от типа ответа. */
export function nameForSavedImage(suggestedName: string, extension: string): string {
  const stem = suggestedName.replace(/\.[a-z0-9]{1,5}$/i, '')
  const current = /\.([a-z0-9]{1,5})$/i.exec(suggestedName)?.[1]?.toLowerCase()
  const same = current === extension || (current === 'jpeg' && extension === 'jpg')
  return same ? suggestedName : `${stem || 'image'}.${extension}`
}
