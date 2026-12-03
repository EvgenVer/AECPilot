// Tests for making the "ask a specialist" tool reachable (task 3C.7).
//
// Two things are pinned here, and both are the reason this file exists rather
// than the merge helper being trusted twice:
//
//   1. registration reaches EVERY profile — a specialist created without
//      cloning starts with a config.yaml that has none of our servers, and a
//      tool missing from that profile means `@name` silently does nothing in
//      that specialist's chat;
//   2. the roster snapshot carries the two fields the tool needs and nothing
//      else. A file that carries more than its reader needs is a file that
//      leaks.

import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import {
  AEC_ROSTER_CALL_TIMEOUT_SECONDS,
  profileConfigPaths,
  writeRosterSnapshot
} from './register-aec-roster.mjs'

// Full review 2026-12-02 (M18): the core's default call timeout (300 s) dropped a
// specialist's answer the tool itself still waited for.
describe('call timeout', () => {
  it("outlasts the tool's own wait for the specialist", () => {
    const runner = fs.readFileSync(
      path.join(import.meta.dirname, '..', 'mcp', 'aec_roster', 'src', 'aec_roster', 'runner.py'),
      'utf-8'
    )
    const ask = Number(/^ASK_TIMEOUT_SECONDS = (\d+)/m.exec(runner)?.[1])
    expect(ask).toBeGreaterThan(0)
    expect(AEC_ROSTER_CALL_TIMEOUT_SECONDS).toBeGreaterThan(ask)
  })
})

const made = []

function home() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'aec-roster-test-'))
  made.push(dir)
  return dir
}

afterEach(() => {
  while (made.length) fs.rmSync(made.pop(), { recursive: true, force: true })
})

describe('profileConfigPaths', () => {
  it('is the default profile alone when there are no named profiles', () => {
    const dir = home()

    expect(profileConfigPaths(dir)).toEqual([path.join(dir, 'config.yaml')])
  })

  it("reaches every named profile — a specialist's own chat needs its own copy", () => {
    const dir = home()
    fs.mkdirSync(path.join(dir, 'profiles', 'smeta'), { recursive: true })
    fs.mkdirSync(path.join(dir, 'profiles', 'elektrika'), { recursive: true })

    const found = profileConfigPaths(dir)

    expect(found).toContain(path.join(dir, 'profiles', 'smeta', 'config.yaml'))
    expect(found).toContain(path.join(dir, 'profiles', 'elektrika', 'config.yaml'))
  })

  it('names a profile that has no config.yaml yet — a fresh specialist has none', () => {
    const dir = home()
    fs.mkdirSync(path.join(dir, 'profiles', 'novyi'), { recursive: true })

    expect(profileConfigPaths(dir)).toContain(path.join(dir, 'profiles', 'novyi', 'config.yaml'))
  })

  it('ignores a stray file among the profile directories', () => {
    const dir = home()
    fs.mkdirSync(path.join(dir, 'profiles'), { recursive: true })
    fs.writeFileSync(path.join(dir, 'profiles', 'readme.txt'), 'не профиль')

    expect(profileConfigPaths(dir)).toEqual([path.join(dir, 'config.yaml')])
  })
})

describe('writeRosterSnapshot', () => {
  it('carries the profile name and the name a person calls them by', () => {
    const file = path.join(home(), 'roster.json')

    expect(writeRosterSnapshot([{ name: 'smeta', title: 'Смета' }], file)).toBe(true)
    expect(JSON.parse(fs.readFileSync(file, 'utf-8'))).toEqual({
      specialists: [{ name: 'smeta', title: 'Смета' }]
    })
  })

  it('carries nothing else — looks, sessions and previews stay out of the file', () => {
    const file = path.join(home(), 'roster.json')
    writeRosterSnapshot(
      [{ name: 'smeta', title: 'Смета', chatSessionId: 'с-1', preview: 'чем занят' }],
      file
    )

    const raw = fs.readFileSync(file, 'utf-8')
    expect(raw).not.toContain('chatSessionId')
    expect(raw).not.toContain('preview')
  })

  it('an unnamed specialist keeps an empty title, not a missing key', () => {
    const file = path.join(home(), 'roster.json')
    writeRosterSnapshot([{ name: 'smeta' }], file)

    expect(JSON.parse(fs.readFileSync(file, 'utf-8')).specialists[0].title).toBe('')
  })


  // -- задача 3D.4: отметка свежести ------------------------------------------
  //
  // После переезда роестра на их плагин снимок кормит опрос в главном
  // процессе. Отличить «никто не завёл нового специалиста» от «снимок никто
  // больше не пишет» по содержимому файла нельзя — оба случая дают один и тот
  // же файл. Отсюда отметка рядом.

  it('stamps when the snapshot was last confirmed', () => {
    const file = path.join(home(), 'roster.json')
    writeRosterSnapshot([{ name: 'smeta', title: 'Смета' }], file, () => Date.parse('2026-09-05T10:00:00Z'))

    expect(fs.readFileSync(`${file}.seen`, 'utf-8').trim()).toBe('2026-09-05T10:00:00.000Z')
  })

  it('refreshes the stamp even when the roster did not change', () => {
    const file = path.join(home(), 'roster.json')
    const roster = [{ name: 'smeta', title: 'Смета' }]

    writeRosterSnapshot(roster, file, () => Date.parse('2026-09-05T10:00:00Z'))
    // Второй вызов ничего не переписывает — и это важно: перезапись файла
    // перезапустила бы MCP-сервер на ровном месте.
    expect(writeRosterSnapshot(roster, file, () => Date.parse('2026-09-05T10:01:00Z'))).toBe(false)

    // Но отметка обновилась: иначе живой опрос выглядел бы остановившимся
    // ровно тогда, когда роестр стабилен, — то есть в самом обычном случае.
    expect(fs.readFileSync(`${file}.seen`, 'utf-8').trim()).toBe('2026-09-05T10:01:00.000Z')
  })

  it('says nothing changed when nothing changed — the roster is re-read often', () => {
    const file = path.join(home(), 'roster.json')
    const roster = [{ name: 'smeta', title: 'Смета' }]

    expect(writeRosterSnapshot(roster, file)).toBe(true)
    expect(writeRosterSnapshot(roster, file)).toBe(false)
    expect(writeRosterSnapshot([{ name: 'smeta', title: 'Сметчик' }], file)).toBe(true)
  })
})

describe('a hidden specialist stays reachable', () => {
  // Task 3C.8 left this check waiting for the ask-by-name tests to exist. It is
  // the whole promise of hiding: it removes a specialist from the LIST, not
  // from the work — and the snapshot is what the tool calls the roster.
  it('is in the snapshot like everyone else', () => {
    const file = path.join(home(), 'roster.json')
    writeRosterSnapshot(
      [
        { name: 'smeta', title: 'Смета', hidden: false },
        { name: 'arhiv', title: 'Архив', hidden: true }
      ],
      file
    )

    const written = JSON.parse(fs.readFileSync(file, 'utf-8')).specialists
    expect(written.map((one) => one.name)).toEqual(['smeta', 'arhiv'])
    // И «скрыт» в файл не едет: инструменту это знать незачем, а лишнее поле в
    // файле — это лишнее, что однажды на него завяжут.
    expect(fs.readFileSync(file, 'utf-8')).not.toContain('hidden')
  })
})
