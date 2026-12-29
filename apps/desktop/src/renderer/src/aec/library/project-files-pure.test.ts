import { describe, expect, it } from 'vitest'

import {
  artifactIdentity,
  collectArtifactsForSession
} from '../../donor/app/artifacts/artifact-utils'
import type { SessionInfo, SessionMessage } from '../../donor/types/hermes'

import { filesInAnswer } from './project-files-pure'

const CWD = 'D:\\Мой проект'
const chat = { cwd: CWD, id: 's1', title: 'График' } as SessionInfo
const collect = (...messages: Partial<SessionMessage>[]) =>
  collectArtifactsForSession(chat, messages as SessionMessage[])

describe('«Библиотека» lists the files of our chats (T139)', () => {
  it('finds linked files: relative, with spaces, encoded, absolute', () => {
    const answer = [
      '- [График](<workspace/График РД — 1.xlsx>)',
      '- [Записка](workspace/Записка КР.docx)',
      '- ![Узел](workspace/%D0%A3%D0%B7%D0%B5%D0%BB.png)',
      '- [План](D:\\Мой проект\\workspace\\План (v2).pdf)',
      '- [Сайт](https://example.com/a.pdf)'
    ].join('\n')
    expect(filesInAnswer(answer, CWD)).toEqual([
      'D:\\Мой проект\\workspace\\График РД — 1.xlsx',
      'D:\\Мой проект\\workspace\\Записка КР.docx',
      'D:\\Мой проект\\workspace\\Узел.png',
      'D:\\Мой проект\\workspace\\План (v2).pdf'
    ])
  })

  it('a name in code counts only when the line says the file was made', () => {
    expect(filesInAnswer('Сохранил в `workspace/a.xlsx`.', CWD)).toHaveLength(1)
    expect(filesInAnswer('Прочитал `workspace/a.xlsx`.', CWD)).toHaveLength(0)
    expect(filesInAnswer('Запись не удалась: `workspace/a.xlsx`.', CWD)).toHaveLength(0)
  })

  it('an extension alone is not a file (owner remark 2026-12-29)', () => {
    expect(filesInAnswer('Схема сохранена: `.lir` и `.dxf`, шаблон `шаблон.dxf`.', CWD)).toEqual([
      'D:\\Мой проект\\шаблон.dxf'
    ])
  })

  it('a link to a MEDIA tag names its file whole', () => {
    expect(filesInAnswer('[Схема](MEDIA:D:/Мой проект/схема 1.lir)', CWD)).toEqual([
      'D:/Мой проект/схема 1.lir'
    ])
    expect(filesInAnswer('[Схема](MEDIA:D:/a/схема.s2l)', CWD)).toEqual(['D:/a/схема.s2l'])
  })

  it('a place in the file and a title of the link are not part of its name', () => {
    expect(filesInAnswer('[а](план.pdf#page=3), [б](<Лист 2.pdf> "Лист")', CWD)).toEqual([
      'D:\\Мой проект\\план.pdf',
      'D:\\Мой проект\\Лист 2.pdf'
    ])
  })

  it('`./` and the full path are one file', () => {
    const records = collect({
      content: '![Узел](./workspace/a.png)\n\n[ещё раз](D:\\Мой проект\\workspace\\a.png)',
      role: 'assistant'
    })
    expect(records.map((one) => one.value)).toEqual(['D:\\Мой проект\\workspace\\a.png'])
  })

  it('shows a readable name and lists a file once', () => {
    const path = 'D:\\Мой проект\\workspace\\Отчёт 1.md'
    const records = collect(
      {
        role: 'tool',
        tool_name: 'write_file',
        content: JSON.stringify({ files_modified: [path], resolved_path: path })
      },
      { content: 'Отчёт: [Отчёт 1](<workspace/Отчёт 1.md>)', role: 'assistant' }
    )
    expect(records.map((one) => [one.label, one.kind])).toEqual([['Отчёт 1.md', 'file']])
    expect(records[0].id).toBe(`s1:${artifactIdentity(path)}`)
  })

  it('a web address keeps its own record', () => {
    const [record] = collect({ content: 'Норма — https://example.com/sp63', role: 'assistant' })
    expect(record).toMatchObject({ kind: 'link', value: 'https://example.com/sp63' })
  })
})

describe('a MEDIA path with a space (owner remark 2026-12-21)', () => {
  it('the library lists the whole file once, not the folder the donor cut it to', () => {
    const dwg = 'D:\\Мой проект\\Расчёты КЖ\\Узлы\\рамка торца.dwg'
    const records = collect({ content: `Готово.\n\nMEDIA:${dwg}`, role: 'assistant' })
    expect(records.map((one) => one.value)).toEqual([dwg])
    expect(records[0].label).toBe('рамка торца.dwg')
  })

  it('a tag inside a sentence is read whole too', () => {
    const dwg = 'D:\\Мой проект\\Узлы\\план этажа.dwg'
    const records = collect({ content: `Сохранил MEDIA:${dwg}, проверьте.`, role: 'assistant' })
    expect(records.map((one) => one.value)).toEqual([dwg])
  })
})
