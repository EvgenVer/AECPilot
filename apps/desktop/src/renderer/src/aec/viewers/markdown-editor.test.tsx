import { cleanup, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

import { $notifications, clearNotifications } from '../../donor/store/notifications'
import { AecI18nProvider } from '../../shared/i18n'

import { MarkdownEditor, minePath } from './MarkdownEditor'
import { closeAllDocuments, openDocument } from './viewer-store'

// The first test pays for loading the editor; on a loaded machine (the full run beside
// e2e and installers, 2026-12-02) that took over the default 1 s once.
const EDITOR_UP = { timeout: 30_000 }

/**
 * Задача 4.5. Проверяется, что редактор действительно поднимается на нашем
 * файле и что несохранённое доезжает до диска при уходе — это две вещи, из-за
 * которых правка теряется молча.
 *
 * Сам набор текста здесь не имитируется: ProseMirror ловит ввод через события
 * `beforeinput` и composition, которых в jsdom нет; проверять их значило бы
 * проверять jsdom. Набор — пункт ручного чек-листа.
 */

const readDocument = vi.fn()
const writeVaultFile = vi.fn()

function show(): void {
  render(
    <AecI18nProvider>
      <MarkdownEditor />
    </AecI18nProvider>
  )
}

function bytesOf(text: string): ArrayBuffer {
  const encoded = new TextEncoder().encode(text)
  return encoded.buffer as ArrayBuffer
}

beforeEach(() => {
  closeAllDocuments()
  // История вызовов, а не только реализация: `mockResolvedValue` её не чистит,
  // и «не вызывался» проверялся бы против чужого теста.
  readDocument.mockClear()
  writeVaultFile.mockClear()
  readDocument.mockResolvedValue({
    bytes: bytesOf('# Кабельный журнал\n\nтекст страницы'),
    name: 'страница.md',
    ok: true,
    path: 'C:/p/страница.md',
    size: 10
  })
  writeVaultFile.mockResolvedValue({ ok: true })
  Object.defineProperty(window, 'aecpilot', {
    configurable: true,
    value: {
      getVaultTree: vi.fn().mockResolvedValue([
        {
          children: [{ name: 'схема.png', path: 'media/схема.png', type: 'file' }],
          name: 'media',
          path: 'media',
          type: 'dir'
        }
      ]),
      onVaultChanged: (cb: (paths: string[]) => void) => {
        vaultChanged = cb
        return () => {
          vaultChanged = null
        }
      },
      readDocument,
      writeVaultFile,
      getCurrentProject: vi.fn().mockResolvedValue({ name: 'p', vaultPath: 'C:/p' })
    }
  })
})

let vaultChanged: ((paths: string[]) => void) | null = null

afterEach(() => {
  cleanup()
})

describe('редактор markdown', () => {
  test('поднимается и показывает содержимое файла', async () => {
    openDocument({ locator: {}, relPath: 'wiki/страница.md' })
    show()

    // Заголовок доехал до разметки — значит и загрузка, и разбор markdown, и
    // подъём редактора отработали.
    await waitFor(() => expect(screen.getByText('Кабельный журнал')).toBeTruthy(), EDITOR_UP)
    expect(document.querySelector('.ProseMirror')).toBeTruthy()
    // The first test pays for loading Milkdown: the full run of 2026-12-03 took over the
    // group's 30 s here once, alone it is ~2 s.
  }, 60_000)

  test('шапка YAML страницы вики не попадает в редактор и не переписывается (H6)', async () => {
    readDocument.mockResolvedValue({
      bytes: bytesOf(
        '---\ntitle: Кабельный журнал\ntags: [kr, cable]\n---\n\n# Кабельный журнал\n'
      ),
      name: 'страница.md',
      ok: true,
      path: 'C:/p/страница.md',
      size: 10
    })
    openDocument({ locator: {}, relPath: 'wiki/страница.md' })
    show()

    await waitFor(() => expect(screen.getByText('Кабельный журнал')).toBeTruthy(), EDITOR_UP)
    const editor = document.querySelector('.ProseMirror')
    expect(editor?.querySelector('hr')).toBeNull()
    expect(editor?.textContent).not.toContain('tags:')
    cleanup()
    // Уход без правки ничего не пишет: шапка + тело совпали с диском.
    await new Promise((resolve) => setTimeout(resolve, 20))
    expect(writeVaultFile).not.toHaveBeenCalled()
  })

  test('файл источника этим редактором не открывается', () => {
    // Источники read-only (SPEC UR2, AC6): редактор для них не поднимается
    // вовсе, а не «поднимается и не сохраняет».
    openDocument({ locator: {}, relPath: 'ТУ.md', sourceId: 'src-1' })
    show()

    expect(readDocument).not.toHaveBeenCalled()
    expect(document.querySelector('.ProseMirror')).toBeNull()
  })

  test('ссылка [[…]] подсвечена и несёт свою цель', async () => {
    // Задача 4.6. Подсветка — украшение поверх текста: в документе остаётся
    // тот же `[[…]]`, и файл от неё не меняется ни на символ.
    readDocument.mockResolvedValue({
      bytes: bytesOf('см. [[Кабельный журнал]] далее'),
      name: 'страница.md',
      ok: true,
      path: 'C:/p/страница.md',
      size: 10
    })
    openDocument({ locator: {}, relPath: 'wiki/страница.md' })
    show()

    await waitFor(() => expect(document.querySelector('[data-wikilink]')).toBeTruthy(), EDITOR_UP)
    const link = document.querySelector('[data-wikilink]')
    expect(link?.getAttribute('data-wikilink')).toBe('Кабельный журнал')
    // Скобки на месте — текст не подменён.
    expect(document.querySelector('.ProseMirror')?.textContent).toContain('[[Кабельный журнал]]')
  })

  test('ошибка чтения показывается, а не проглатывается', async () => {
    readDocument.mockResolvedValue({ error: 'Файл не найден', ok: false })
    openDocument({ locator: {}, relPath: 'wiki/нет.md' })
    show()

    await waitFor(() => expect(screen.getByText(/Файл не найден/)).toBeTruthy(), EDITOR_UP)
  })

  // Задача T74 (UR56): файл изменили снаружи, своих правок нет — текст
  // подменяется сам, без вопроса и без записи на диск.
  test('изменённый агентом файл без правок в окне перечитывается сам', async () => {
    openDocument({ locator: {}, relPath: 'wiki/страница.md' })
    show()
    await waitFor(() => expect(screen.getByText('Кабельный журнал')).toBeTruthy(), EDITOR_UP)

    readDocument.mockResolvedValue({
      bytes: bytesOf('# Новая версия агента'),
      name: 'страница.md',
      ok: true,
      path: 'C:/p/страница.md',
      size: 10
    })
    vaultChanged?.(['wiki/страница.md'])

    await waitFor(() => expect(screen.getByText('Новая версия агента')).toBeTruthy(), EDITOR_UP)
    expect(screen.queryByRole('alert')).toBeNull()
    expect(writeVaultFile).not.toHaveBeenCalled()
  })

  test('чужой файл в событии не трогает открытый', async () => {
    openDocument({ locator: {}, relPath: 'wiki/страница.md' })
    show()
    await waitFor(() => expect(screen.getByText('Кабельный журнал')).toBeTruthy(), EDITOR_UP)
    const reads = readDocument.mock.calls.length
    vaultChanged?.(['wiki/другая.md'])
    await new Promise((resolve) => setTimeout(resolve, 20))
    expect(readDocument.mock.calls.length).toBe(reads)
  })

  // Задача T75 (UR55): картинки vault — байтами через мост, по пути и по имени.
  test('![](путь) и ![[имя]] показывают картинку из vault', async () => {
    URL.createObjectURL = vi.fn(() => 'blob:картинка')
    readDocument.mockImplementation(async (rel: string) =>
      rel.endsWith('.md')
        ? {
            bytes: bytesOf('![план](../media/схема.png)\n\nи ![[схема.png]]'),
            name: 'страница.md',
            ok: true,
            path: 'C:/p/страница.md',
            size: 10
          }
        : { bytes: new ArrayBuffer(4), name: 'схема.png', ok: true, path: 'C:/p/x', size: 4 }
    )
    openDocument({ locator: {}, relPath: 'wiki/страница.md' })
    show()

    await waitFor(() =>
      expect(document.querySelectorAll('img[data-vault-image][src="blob:картинка"]').length).toBe(2)
    )
    expect(readDocument).toHaveBeenCalledWith('media/схема.png')
  })
})

// Full review 2026-12-02 (L18): the write on leaving the tab failed — the person is told,
// with the file's path, instead of the edit vanishing silently.
test('несохранённое при уходе не записалось — уведомление с путём', async () => {
  clearNotifications()
  writeVaultFile.mockResolvedValue({ ok: false, error: 'диск занят' })
  openDocument({ locator: {}, relPath: 'wiki/страница.md' })
  show()
  await waitFor(() => expect(screen.getByText('Кабельный журнал')).toBeTruthy(), EDITOR_UP)

  // ProseMirror reads DOM changes through its MutationObserver: an edit without the
  // `beforeinput` events jsdom lacks.
  const paragraph = [...document.querySelectorAll('.ProseMirror p')].find((one) =>
    one.textContent?.includes('текст страницы')
  )
  const node = paragraph?.firstChild as Text
  node.data = 'текст страницы с правкой'
  await new Promise((resolve) => setTimeout(resolve, 50))
  cleanup()

  await waitFor(() => expect(writeVaultFile).toHaveBeenCalled(), EDITOR_UP)
  await waitFor(() =>
    expect(
      $notifications.get().some((one) => `${one.title} ${one.message}`.includes('wiki/страница.md'))
    ).toBe(true)
  )
})

// Review of the full-review fixes (M13): another project was opened while the tab still held
// an unsaved edit. The edit goes into the project it was loaded from, not into the void.
test('правка при смене проекта записывается в свой проект', async () => {
  const getCurrentProject = vi.fn().mockResolvedValue({ name: 'p', vaultPath: 'C:/p' })
  window.aecpilot.getCurrentProject = getCurrentProject
  openDocument({ locator: {}, relPath: 'wiki/страница.md' })
  show()
  await waitFor(() => expect(screen.getByText('Кабельный журнал')).toBeTruthy(), EDITOR_UP)

  const paragraph = [...document.querySelectorAll('.ProseMirror p')].find((one) =>
    one.textContent?.includes('текст страницы')
  )
  const node = paragraph?.firstChild as Text
  node.data = 'текст страницы с правкой'
  await new Promise((resolve) => setTimeout(resolve, 50))
  getCurrentProject.mockResolvedValue({ name: 'q', vaultPath: 'C:/q' })
  readDocument.mockClear()
  cleanup()

  await waitFor(() => expect(writeVaultFile).toHaveBeenCalled(), EDITOR_UP)
  const [rel, text, vault] = writeVaultFile.mock.calls[0]
  expect(rel).toBe('wiki/страница.md')
  expect(text).toContain('с правкой')
  expect(vault).toBe('C:/p')
  // The same relative path in the other project is another file: it is not read.
  expect(readDocument).not.toHaveBeenCalled()
})

// Ревью T84: вкладку закрыли при открытом вопросе «чья версия» — своя правка
// ложится копией рядом, файл агента не трогается.
test('копия своей правки — рядом, с пометкой в имени', () => {
  expect(minePath('notes/ссылки.md')).toBe('notes/ссылки (моя правка).md')
  expect(minePath('wiki.v2/README')).toBe('wiki.v2/README (моя правка)')
})
