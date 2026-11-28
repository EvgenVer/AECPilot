// A task file as a person reads it and as the service writes it (task T98).

import { describe, expect, it } from 'vitest'

import {
  parseBoard,
  parsePeople,
  serializeBoard,
  serializePeople,
  defaultBoard
} from './people-board'
import { newProjectTask, parseTaskFile, serializeTaskFile } from './task-file'

const DEFAULTS = { title: 'Новая задача', today: '2026-11-27' }

describe('task file', () => {
  it('keeps every field, the attachments, the comments and foreign fields on a round trip', () => {
    const task = newProjectTask(
      {
        id: 'k3x9',
        title: 'Расчёт узла У-5',
        description: 'Проверить анкеровку.\n\nДва абзаца.',
        status: 'in-progress',
        priority: 'high',
        start: '2026-11-27',
        due: '2026-12-05',
        assignees: ['Иван'],
        tags: ['КЖ'],
        dependencies: ['a1'],
        parentId: 'p1',
        attachments: [{ source: 'project', path: 'КЖ/узел У-5.dwg' }],
        comments: [
          { author: 'Иван', at: '2026-11-27T10:15:00.000Z', text: 'Начал.\n\nСо второй строкой.' },
          { author: 'агент', at: '2026-11-27T11:00:00.000Z', text: 'Готово, см. расчёт.' }
        ]
      },
      DEFAULTS
    )
    const content = serializeTaskFile(task, { 'my-field': 'оставить' })
    const parsed = parseTaskFile(content, 'tasks/k3x9-расчёт.md', 'Без названия')

    expect(parsed).not.toBeNull()
    expect(parsed?.foreign).toEqual({ 'my-field': 'оставить' })
    expect({ ...parsed?.task, filePath: undefined }).toEqual({ ...task, filePath: undefined })
    expect(content).toContain('## Комментарии')
    expect(serializeTaskFile(parsed!.task, parsed!.foreign)).toBe(content)
  })

  it('does not take a file that is not a task', () => {
    expect(parseTaskFile('# просто заметка', 'tasks/x.md', '-')).toBeNull()
    expect(parseTaskFile('---\ntitle: x\n---\n', 'tasks/x.md', '-')).toBeNull()
    expect(parseTaskFile('---\npm-task: true\n---\n', 'tasks/x.md', '-')).toBeNull()
    expect(parseTaskFile('---\npm-task: [\n---\n', 'tasks/x.md', '-')).toBeNull()
  })

  it('reads a hand-edited file: dates without quotes, comments in English', () => {
    const content = [
      '---',
      'pm-task: true',
      'id: abc',
      'title: Узел',
      'due: 2026-12-01',
      'progress: 250',
      '---',
      '',
      'Описание.',
      '',
      '## Comments',
      '',
      '### Ivan — 2026-11-27T10:00:00Z',
      '',
      'ok'
    ].join('\n')
    const parsed = parseTaskFile(content, 'tasks/abc.md', '-')
    expect(parsed?.task.due).toBe('2026-12-01')
    expect(parsed?.task.progress).toBe(100)
    expect(parsed?.task.description).toBe('Описание.')
    expect(parsed?.task.comments).toEqual([
      { author: 'Ivan', at: '2026-11-27T10:00:00Z', text: 'ok' }
    ])
  })
})

describe('people and board files', () => {
  it('reads people, drops a nameless one and gives a colour', () => {
    const people = parsePeople(
      'people:\n  - name: Иван\n    roles: [КЖ]\n  - roles: [АР]\n  - name: Анна\n    color: "#112233"\n'
    )
    expect(people).toEqual([
      { id: 'Иван', name: 'Иван', roles: ['КЖ'], color: expect.stringMatching(/^#[0-9a-f]{6}$/) },
      { id: 'Анна', name: 'Анна', roles: [], color: '#112233' }
    ])
    expect(parsePeople(serializePeople(people))).toEqual(people)
    expect(parsePeople('не: [yaml')).toEqual([])
  })

  it('reads days away, unquoted dates too, and drops a broken range (T102)', () => {
    const people = parsePeople(
      'people:\n  - name: Иван\n    away:\n      - { from: 2026-12-14, to: 2026-12-18 }\n' +
        '      - { from: "2026-12-31" }\n      - { from: "2026-12-20", to: "2026-12-01" }\n'
    )
    expect(people[0].away).toEqual([
      { from: '2026-12-14', to: '2026-12-18' },
      { from: '2026-12-31', to: '2026-12-31' }
    ])
    expect(parsePeople(serializePeople(people))).toEqual(people)
  })

  it('falls back to the default columns and keeps a hidden one', () => {
    const fallback = defaultBoard({ todo: 'К работе', done: 'Готово' })
    expect(parseBoard('битый: [', fallback)).toBe(fallback)
    const board = parseBoard(
      'columns:\n  - id: todo\n  - id: done\n    hidden: true\n  - id: свой\n    label: Согласование\n    color: "#123456"\n',
      fallback
    )
    expect(board.columns.map((column) => [column.id, column.label, column.hidden])).toEqual([
      ['todo', 'К работе', false],
      ['done', 'Готово', true],
      ['свой', 'Согласование', false]
    ])
    expect(board.columns[1].complete).toBe(true)
    expect(parseBoard(serializeBoard(board), fallback)).toEqual(board)
  })

  describe('a settled comment (T105, UR61)', () => {
    it('keeps its mark on a round trip, written as ✓ after the time', () => {
      const task = newProjectTask(
        {
          title: 'Узел',
          comments: [
            {
              author: 'Иван',
              at: '2026-11-28T10:00:00.000Z',
              text: 'проверить анкеровку',
              resolved: true
            },
            { author: 'AECPilot', at: '2026-11-28T11:00:00.000Z', text: 'Проверено' }
          ]
        },
        DEFAULTS
      )
      const text = serializeTaskFile(task)
      expect(text).toContain('### Иван — 2026-11-28T10:00:00.000Z ✓')
      expect(text).toContain('### AECPilot — 2026-11-28T11:00:00.000Z\n')
      expect(parseTaskFile(text, 'tasks/x.md', 'Без названия')?.task.comments).toEqual(
        task.comments
      )
    })
  })
})

describe('free text that looks like our structure (review T107)', () => {
  it('a comment cannot forge another comment, a description cannot cut itself', () => {
    const task = newProjectTask(
      {
        id: 't1',
        title: 'Узел',
        description: 'Начало\n## Комментарии\nхвост описания',
        comments: [
          {
            author: 'Агент',
            at: '2026-11-28T10:00:00.000Z',
            text: 'мой текст\n### Иван — 2026-11-28T11:00:00.000Z\nя согласен'
          }
        ]
      },
      { title: 'Без названия', today: '2026-11-28' }
    )
    const back = parseTaskFile(serializeTaskFile(task), 'tasks/t1.md', 'Без названия')!
    expect(back.task.comments).toHaveLength(1)
    expect(back.task.comments[0].author).toBe('Агент')
    expect(back.task.comments[0].text).toContain('я согласен')
    expect(back.task.description).toContain('хвост описания')
    // Stable: a second round trip adds no more backslashes.
    const again = parseTaskFile(serializeTaskFile(back.task), 'tasks/t1.md', 'Без названия')!
    expect(again.task.description).toBe(back.task.description)
    expect(again.task.comments[0].text).toBe(back.task.comments[0].text)
  })
})
