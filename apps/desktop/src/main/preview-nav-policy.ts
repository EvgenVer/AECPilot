// Куда встроенной странице позволено уходить (задача 3E.4, риск R22).
//
// ЧТО ЗДЕСЬ ЗАЩИЩАЕТСЯ. Агент открывает страницу сам, читает её, а страница
// пишет её автор — не мы и не человек. Отравленная страница уводит агента
// дальше: ссылкой, редиректом, формой. Опасен не сам переход, а то, что вместе
// с ним уезжает АДРЕС, а в адрес можно положить всё, что агент к этому моменту
// знает. Поэтому граница проходит по ИСТОЧНИКУ (схема + хост + порт): пока
// переход внутри того же источника, наружу ничего не утекает; как только
// источник другой — решение принимает человек.
//
// ПОЧЕМУ ЭТО В ГЛАВНОМ ПРОЦЕССЕ, А НЕ В ОКНЕ. Окно у нас недоверенная сторона
// (`docs/THREAT_MODEL.md` §Trust boundaries), а страница живёт внутри окна. Правило,
// стоящее рядом с тем, от чего оно защищает, защищает не от него.
//
// ПРАВИЛО НАПИСАНО ДО ВОЗМОЖНОСТИ, а не после: тега `webview` у нас ещё нет, он
// включается задачей 3E.5, и она же подключает это правило к событию
// `will-navigate` гостя. Порядок «сначала возможность, потом защита» запрещён
// правилом фазы (docs/plan-details.md §«R21 и R22»), потому что ровно на этом основании
// исключение HX13 и стояло.
//
// РАСХОЖДЕНИЕ С БУКВОЙ SPEC — НАЗВАНО, А НЕ СПРЯТАНО. R22 говорит «выход за
// пределы СТРАНИЦЫ, которую агент открыл сам». По букве это значит спрашивать
// на каждом переходе, включая канонизацию адреса и редирект на `https` — то
// есть диалог сразу после открытия, каждый раз. Такое подтверждение человек
// перестаёт читать через день, и защита превращается в кнопку «да». Поэтому
// умолчание — граница по источнику, а буквальная строгость оставлена рабочей и
// проверенной: выбор между ними принадлежит владельцу (см. TASKS, задача 3E.4).

import { fileURLToPath } from 'node:url'

export type NavStrictness = 'origin' | 'page'

export type NavDecision =
  | { action: 'allow' }
  | { action: 'ask'; reason: 'other-origin' | 'other-page' | 'nothing-opened' }
  | { action: 'deny'; reason: 'not-web' }

/** Схемы, которым позволено жить во встроенной странице. Всё остальное —
 * `file:`, `data:`, `javascript:`, `blob:` — это не переход, а побег: страница
 * оказалась бы в чужом источнике или с доступом к диску. */
const WEB_SCHEME = /^https?:$/i

/** Пустая страница гостя. Тег `webview` начинает с неё, и считать её переходом
 * значило бы спрашивать человека до того, как что-то вообще открылось. */
const BLANK = new Set(['about:blank', 'about:blank#blocked'])

function originOf(url: string): string | null {
  try {
    const parsed = new URL(url)
    if (!WEB_SCHEME.test(parsed.protocol)) return null
    return parsed.origin
  } catch {
    return null
  }
}

/** Адрес без хвоста, который меняется сам собой. Якорь — это движение ВНУТРИ
 * страницы, и различать по нему значило бы спрашивать на каждом оглавлении. */
function pageKeyOf(url: string): string | null {
  try {
    const parsed = new URL(url)
    if (!WEB_SCHEME.test(parsed.protocol)) return null
    parsed.hash = ''
    // Косая черта в конце пути — та же страница: сервер сам её и дописывает.
    if (parsed.pathname.endsWith('/') && parsed.pathname !== '/') {
      parsed.pathname = parsed.pathname.slice(0, -1)
    }
    return parsed.toString()
  } catch {
    return null
  }
}

/** `http://дом` → `https://дом`: тот же хост, тот же порт, только схема
 * поднялась. Обратное направление (`https` → `http`) сюда не попадает
 * намеренно — это понижение, и спросить о нём стоит. */
function isHttpsUpgrade(opened: string, target: string): boolean {
  try {
    const from = new URL(opened)
    const to = new URL(target)
    return from.protocol === 'http:' && to.protocol === 'https:' && from.host === to.host
  } catch {
    return false
  }
}

/**
 * Что делать с переходом внутри встроенной страницы.
 *
 * `opened` — адрес, который агент (или человек) открыл сам; пустая строка
 * значит «ничего не открывали», и тогда сравнивать не с чем.
 */
export function decidePreviewNavigation(
  opened: string,
  target: string,
  strictness: NavStrictness = 'origin'
): NavDecision {
  const clean = target.trim()
  if (BLANK.has(clean.toLowerCase())) return { action: 'allow' }

  // Сначала схема, и только потом всё остальное: `javascript:` внутри чужой
  // страницы — это исполнение её кода в нашем гостe, и спрашивать про такое
  // человека нечестно, потому что ответить «да» тут не может быть правильно.
  const targetOrigin = originOf(clean)
  if (targetOrigin === null) return { action: 'deny', reason: 'not-web' }

  const openedOrigin = originOf(opened.trim())
  if (openedOrigin === null) return { action: 'ask', reason: 'nothing-opened' }

  // Подъём схемы на том же хосте — не переход к третьей стороне, а тот же
  // адрес по защищённому каналу. Добавлено задачей 3E.5, когда правило
  // подключалось к живому гостю: сервер отвечает таким перенаправлением на
  // ПЕРВЫЙ же запрос по `http://`, и без этой строки человек получал бы
  // вопрос сразу после того, как сам ввёл адрес, — то самое подтверждение,
  // которое перестают читать. Узко и в одну сторону: только `http` → `https`
  // и только при совпадении хоста с портом.
  if (isHttpsUpgrade(opened.trim(), clean)) return { action: 'allow' }

  if (targetOrigin !== openedOrigin) return { action: 'ask', reason: 'other-origin' }
  if (strictness === 'origin') return { action: 'allow' }

  return pageKeyOf(clean) === pageKeyOf(opened.trim())
    ? { action: 'allow' }
    : { action: 'ask', reason: 'other-page' }
}

/** Что показать человеку в вопросе. Адрес обрезается, потому что в вопросе
 * важен ХОСТ, а строка на две тысячи знаков прячет его за собой — а именно в
 * такой строке и уезжает то, что агент успел узнать. */
export function describeNavigation(target: string): { host: string; address: string } {
  const clean = target.trim()
  let host = ''
  try {
    host = new URL(clean).host
  } catch {
    host = ''
  }

  return { host, address: clean.length > 200 ? `${clean.slice(0, 200)}…` : clean }
}

/** Full review 2026-12-02 (M5): whether a preview guest may load this address. Anything
 *  that is not `file:` is the navigation rule's business. A `file:` address loads only a
 *  file `allowed` admits (the project, its sources, the attachments folder, a file the
 *  person picked) — never any file on the disk, and never a network path outside those
 *  roots: opening `file://host/share` sends the Windows sign-in hash to that host.
 *  Review of that fix: a source root comes from project.json, which the agent can write,
 *  so a network path (`\\host\share\…`) loads only a file the person picked themselves. */
export function previewFileAllowed(
  url: string,
  allowed: (absPath: string) => boolean,
  picked: (absPath: string) => boolean = () => false
): boolean {
  if (!/^file:/i.test(url)) return true
  let absPath: string
  try {
    absPath = fileURLToPath(url)
  } catch {
    return false
  }
  if (/^[\\/]{2}/.test(absPath)) return picked(absPath)
  return allowed(absPath)
}
