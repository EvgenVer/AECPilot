// Задача T77 (UR55): какая ссылка из ответа агента — документ для окна документов.
//
// Правило владельца (2026-11-17): md, PDF, Word, Excel и текст — в окне
// документов; веб-страницы, HTML и картинки — в предпросмотре, как у донора.
// Здесь — только разбор ссылки; принадлежит ли файл проекту, решает главный
// процесс (`locateDocument`): чужой файл тоже уходит в предпросмотр.

import { filePathFromMediaPath, mediaPathFromMarkdownHref } from '../../donor/lib/media'
import { previewTargetFromMarkdownHref } from '../../donor/lib/preview-targets'

/** Те же форматы, что раздаёт окно документов (`DocumentViewer`, BY_FORMAT). */
const DOCUMENT = /\.(md|markdown|pdf|docx|xlsx|csv|txt)$/i

/** Схема в начале ссылки (`https:`, `mailto:`), но не буква диска (`C:`). */
const SCHEME = /^[a-z][a-z0-9+.-]+:/i

/** T138: a path the agent named relative to the chat's folder, in full. Without a folder,
 *  or when the path is already full, it stays as it is. */
export function absoluteFrom(cwd: string | null | undefined, target: string): string {
  if (!cwd || /^(?:[a-z][a-z0-9+.-]*:|[\\/~])/i.test(target)) return target
  const slash = cwd.includes('\\') ? '\\' : '/'
  const rest = target.replace(/^(?:\.[\\/])+/, '').replace(/[\\/]/g, slash)
  return `${cwd.replace(/[\\/]+$/, '')}${slash}${rest}`
}

/** Путь к документу из ссылки агента, или `null`, если ссылка — не документ. */
export function documentTargetFromHref(href: string | undefined): string | null {
  if (!href) return null
  const wrapped = mediaPathFromMarkdownHref(href) ?? previewTargetFromMarkdownHref(href)
  let target: string
  if (wrapped !== null) target = wrapped
  else if (href.startsWith('#')) return null
  else if (/^file:/i.test(href)) target = href
  else if (SCHEME.test(href)) return null
  else target = href
  if (/^file:/i.test(target)) target = filePathFromMediaPath(target)
  // `%20` и кириллица в markdown-ссылке приходят закодированными. Обёртка донора уже
  // раскрыта: `%20` внутри неё может быть частью имени файла, и решает это диск (T159,
  // `main/named-file.ts`).
  if (wrapped === null) {
    try {
      target = decodeURIComponent(target)
    } catch {
      // Нераскодируемый путь берётся как есть.
    }
  }
  // T138: in a name like «Лист #1.pdf» the `#` is part of the name.
  if (DOCUMENT.test(target)) return target
  // `#страница` и `?…` после имени — не часть имени файла.
  const bare = target.replace(/[?#].*$/, '')
  return DOCUMENT.test(bare) ? bare : null
}
