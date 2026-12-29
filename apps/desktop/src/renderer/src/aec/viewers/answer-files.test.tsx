// @vitest-environment jsdom
// Task T159 (UR87): however the agent names a file it made — by `MEDIA:` or by a link, in
// full or from the project folder — the answer offers the WHOLE path, whatever the folder is
// called. The text goes through the same steps as in the chat: the donor's `renderMediaTags`,
// its preprocessing, the markdown parser and our plugin.
import { cleanup, render, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { MarkdownTextContent } from '../../donor/components/assistant-ui/markdown-text'
import { renderMediaTags } from '../../donor/lib/chat-messages/parts'

const FOLDERS = [
  'Отчёт КР',
  'Отчёт (черновик)',
  'Расчёты КЖ (вариант 2)',
  'Раздел №5, КР и КЖ',
  '100% готово',
  'Лист #1',
  'v1.2 итог',
  'Том [1]',
  'Узлы & детали',
  "О'Нил и Ко",
  'ул. Ленина, д. 5',
  'Скидка 50%20',
  'Папка_с_чертой_ и ~тильдой~',
  'Отчёт'
]
const NAMES = [
  'Записка КР.docx',
  'смета.xlsx',
  'Лист 1.pdf',
  'Итоги.md',
  'рамка торца.dwg',
  'План.pptx'
]

const ROOT = 'D:/Работа/Объект 7'
const encoded = (path: string): string => encodeURI(path).replace(/#/g, '%23')

/** Every way a model names a file; the angle brackets and the quotes are what the core asks for. */
const FORMS: Record<string, (rel: string) => { text: string; path: string }> = {
  'MEDIA, full path with \\': (rel) => {
    const path = `${ROOT}/${rel}`.replace(/\//g, '\\')
    return { text: `MEDIA:${path}`, path }
  },
  'MEDIA, full path with /': (rel) => ({ text: `MEDIA:${ROOT}/${rel}`, path: `${ROOT}/${rel}` }),
  'MEDIA, from the project': (rel) => ({ text: `MEDIA:${rel}`, path: rel }),
  'MEDIA, from a subfolder': (rel) => ({
    text: `MEDIA:workspace/${rel}`,
    path: `workspace/${rel}`
  }),
  'MEDIA with \\ from the project': (rel) => {
    const path = `workspace\\${rel.replace(/\//g, '\\')}`
    return { text: `MEDIA:${path}`, path }
  },
  'MEDIA in backticks': (rel) => ({ text: `MEDIA:\`${rel}\``, path: rel }),
  'MEDIA inside a sentence': (rel) => ({
    text: `Документ готов: MEDIA:workspace/${rel}`,
    path: `workspace/${rel}`
  }),
  'link <relative>': (rel) => ({ text: `[файл](<${rel}>)`, path: rel }),
  'link relative': (rel) => ({ text: `Готово: [файл](${rel}).`, path: rel }),
  'link relative with \\': (rel) => {
    const path = rel.replace(/\//g, '\\')
    return { text: `[файл](${path})`, path }
  },
  'link percent-encoded': (rel) => ({ text: `[файл](${encoded(rel)})`, path: rel }),
  'link <full>': (rel) => ({ text: `[файл](<${ROOT}/${rel}>)`, path: `${ROOT}/${rel}` }),
  'link full': (rel) => ({ text: `[файл](${ROOT}/${rel})`, path: `${ROOT}/${rel}` }),
  'link full with \\': (rel) => {
    const path = `${ROOT}/${rel}`.replace(/\//g, '\\')
    return { text: `[файл](${path})`, path }
  },
  // Owner's remark 2026-12-29: both ways at once.
  'link to a MEDIA tag, full': (rel) => ({
    text: `- [файл](MEDIA:${ROOT}/${rel})`,
    path: `${ROOT}/${rel}`
  }),
  'link to a MEDIA tag, relative': (rel) => ({
    text: `[файл **КР**](MEDIA:workspace/${rel}), проверьте.`,
    path: `workspace/${rel}`
  }),
  'link to a <MEDIA tag>': (rel) => ({
    text: `[файл](<MEDIA:${ROOT}/${rel}>)`,
    path: `${ROOT}/${rel}`
  }),
  'link file://': (rel) => ({
    text: `[файл](file:///${encoded(`${ROOT}/${rel}`)})`,
    path: `${ROOT}/${rel}`
  })
}

const slashes = (path: string): string => path.replace(/\\/g, '/')

function offered(root: HTMLElement): string[] {
  return [...root.querySelectorAll<HTMLElement>('[data-document-link], [title]')]
    .map((one) => one.dataset.documentLink ?? one.getAttribute('title') ?? '')
    .filter((one, at, all) => one !== '' && all.indexOf(one) === at)
    .map((one) => slashes(decodeFile(one)))
}

/** A card keeps a `file:` address as written; the main process reads it (`stripFileScheme`). */
function decodeFile(target: string): string {
  return /^file:\/\/\//i.test(target) ? decodeURIComponent(target.slice(8)) : target
}

beforeEach(() => {
  vi.stubGlobal('aecpilot', {
    locateDocument: vi.fn(async (target: string) => ({ ok: true, relPath: target }))
  })
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

describe.each(Object.keys(FORMS))('%s', (form) => {
  it.each(FOLDERS)('folder «%s»', async (folder) => {
    const wrong: string[] = []
    for (const name of NAMES) {
      const { text, path } = FORMS[form](`${folder}/${name}`)
      const { container, unmount } = render(
        <MarkdownTextContent isRunning={false} text={renderMediaTags(`Готово.\n\n${text}`)} />
      )
      await waitFor(() => expect(container.textContent).toContain('отово'))
      const got = offered(container)
      // An encoded address may reach the main process as written: it reads both spellings
      // from the disk (`main/named-file.ts`).
      const same =
        got.length === 1 &&
        [slashes(path), encoded(slashes(path))].includes(got[0]) &&
        !/\]\(|MEDIA:/.test(container.textContent ?? '')
      if (!same) {
        wrong.push(`${text} -> ${JSON.stringify(got)} | ${container.textContent}`)
      }
      unmount()
    }
    expect(wrong).toEqual([])
  })
})
