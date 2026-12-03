// Задачи 3.7a/3.7b. Проверяется то, ради чего правка построчная: чужой файл,
// который человек читает и правит руками, должен пережить нашу запись целиком —
// с комментариями, порядком и уже сделанным выбором.

import { describe, expect, it } from 'vitest'

import {
  ensureNestedList,
  ensureNestedScalar,
  ensureSectionList,
  ensureSectionScalar,
  ensureTopLevelList,
  forceSectionScalar,
  upgradeSectionList
} from './config-yaml-pure'

describe('дописать поле в их конфиг', () => {
  it('секции нет — добавляется целиком', () => {
    const result = ensureSectionScalar('model:\n  name: x\n', 'wake_word', 'phrase', 'hey pilot')

    expect(result.changed).toBe(true)
    expect(result.text).toContain('wake_word:')
    expect(result.text).toContain('phrase: "hey pilot"')
    expect(result.text, 'соседняя секция цела').toContain('model:')
  })

  it('секция есть, ключа нет — добавляется ключ', () => {
    const result = ensureSectionScalar(
      'wake_word:\n  enabled: true\n',
      'wake_word',
      'phrase',
      'hey pilot'
    )

    expect(result.changed).toBe(true)
    expect(result.text).toContain('  phrase: "hey pilot"')
    expect(result.text).toContain('  enabled: true')
  })

  it('ключ уже есть — файл не трогается, каким бы значение ни было', () => {
    const chosen = 'wake_word:\n  phrase: "эй помощник"\n'

    expect(ensureSectionScalar(chosen, 'wake_word', 'phrase', 'hey pilot')).toEqual({
      text: chosen,
      changed: false,
      unexpectedStructure: false
    })
  })

  it('комментарии и пустые строки внутри секции остаются', () => {
    const yaml = [
      'wake_word:',
      '  # включено вручную',
      '  enabled: true',
      '',
      'model:',
      '  name: x',
      ''
    ].join('\n')

    const result = ensureSectionScalar(yaml, 'wake_word', 'phrase', 'hey pilot')

    expect(result.text).toContain('  # включено вручную')
    expect(result.text).toContain('\n\nmodel:')
  })

  it('секция-скаляр — файл оставляется как есть', () => {
    expect(
      ensureSectionScalar('wake_word: off\n', 'wake_word', 'phrase', 'hey pilot')
    ).toMatchObject({ changed: false, unexpectedStructure: true })
  })

  it('повторный вызов ничего не меняет', () => {
    const once = ensureSectionScalar('model:\n  name: x\n', 'wake_word', 'phrase', 'hey pilot')
    const twice = ensureSectionScalar(once.text, 'wake_word', 'phrase', 'hey pilot')

    expect(twice.changed).toBe(false)
    expect(twice.text).toBe(once.text)
  })

  it('значение с кавычками не разваливает файл', () => {
    const result = ensureSectionScalar('', 'wake_word', 'phrase', 'скажи "пилот"')
    expect(result.text).toContain(String.raw`phrase: "скажи \"пилот\""`)
  })

  // Задача 3.B1д. Число обязано лечь числом: ядро стерпело бы и `"3600"`
  // (`float(value)`), но этот файл читает человек, и число в кавычках он
  // прочитает как чужую ошибку — и «поправит».
  it('число пишется без кавычек, строка — в кавычках', () => {
    expect(ensureSectionScalar('', 'agent', 'run_budget_seconds', 3600).text).toContain(
      'run_budget_seconds: 3600'
    )
    expect(ensureSectionScalar('', 'agent', 'note', '3600').text).toContain('note: "3600"')
  })

  // Задача 3.B4д. Булево в кавычках для их YAML — непустая строка, то есть
  // истина: `auto_prune: "false"` включило бы то, что должно было выключить.
  it('булево пишется словом, без кавычек', () => {
    expect(ensureSectionScalar('', 'sessions', 'auto_prune', false).text).toBe(
      'sessions:\n  auto_prune: false\n'
    )
    expect(ensureSectionScalar('', 'nous', 'guest', true).text).toContain('guest: true')
  })

  // Решение владельца 2026-09-14: у ядра 0.21.2 умолчание `sessions.auto_prune`
  // стало `true` (удалять завершённые сессии старше 90 дней), а `nous.guest` —
  // бесплатный ярус их облака (SPEC HX3). Оба закрепляются УМОЛЧАНИЕМ: человек
  // правит значение в том же файле, и правило больше его не трогает.
  it('выключенная чистка сессий ставится, а выбранное человеком не переписывается', () => {
    const fresh = ensureSectionScalar('agent:\n  model: x\n', 'sessions', 'auto_prune', false)
    expect(fresh.changed).toBe(true)
    expect(fresh.text).toBe('agent:\n  model: x\nsessions:\n  auto_prune: false\n')

    const chosen = ensureSectionScalar(
      'sessions:\n  auto_prune: true\n',
      'sessions',
      'auto_prune',
      false
    )
    expect(chosen.changed).toBe(false)
    expect(chosen.text).toBe('sessions:\n  auto_prune: true\n')
  })

  // Решение владельца 2026-09-15 (замечание D-88, SPEC R10, задача 3.B5д):
  // проверка обновлений ядра на `api.github.com` при каждом старте шлюза
  // выключается тем же правилом — умолчанием, которое не трогает выбранное.
  it('проверка обновлений ядра выключается, а включённая человеком остаётся', () => {
    const fresh = ensureSectionScalar('sessions:\n  auto_prune: false\n', 'updates', 'check', false)
    expect(fresh.changed).toBe(true)
    expect(fresh.text).toBe('sessions:\n  auto_prune: false\nupdates:\n  check: false\n')

    const chosen = ensureSectionScalar('updates:\n  check: true\n', 'updates', 'check', false)
    expect(chosen.changed).toBe(false)
    expect(chosen.text).toBe('updates:\n  check: true\n')
  })

  // Замечание D-40, решение владельца 2026-08-24. `/loop` приходит в композер из
  // каталога ядра БЕЗ нашей работы, и их умолчание — сто ходов одной строкой.
  // Опускаем до десяти, но именно УМОЛЧАНИЕМ: человек правит число в том же
  // файле, и правило больше его не трогает.
  it('потолок циклов ставится, а выбранный человеком не переписывается', () => {
    const first = ensureSectionScalar('', 'loops', 'max_ticks', 10)
    expect(first.text).toContain('max_ticks: 10')
    expect(first.changed).toBe(true)

    const chosen = ensureSectionScalar('loops:\n  max_ticks: 0\n', 'loops', 'max_ticks', 10)
    // `0` у них означает «без предела» — то есть человек снял потолок сознательно,
    // и вернуть его обратно было бы отменой его решения.
    expect(chosen.text).toContain('max_ticks: 0')
    expect(chosen.changed).toBe(false)
  })
})

// Задача 3E.13 (UR38). Набор `kanban` их ядро прячет от обычного разговора
// намеренно: `_check_kanban_mode` пускает к доске либо рабочего, порождённого
// диспетчером, либо профиль, у которого `kanban` записан в `toolsets`. Второй
// путь — наш, потому что доской у нас управляет тот же агент, с которым человек
// разговаривает.
describe('список наборов верхнего уровня', () => {
  it('ключа нет — список дописывается целиком', () => {
    const result = ensureTopLevelList('model:\n  name: x\n', 'toolsets', ['hermes-cli', 'kanban'])

    expect(result.changed).toBe(true)
    expect(result.text).toContain('toolsets:\n  - hermes-cli\n  - kanban\n')
    expect(result.text, 'соседняя секция цела').toContain('model:\n  name: x')
  })

  it('свой список человека не трогается', () => {
    // Дописать в чужой список молча значило бы вернуть то, что он мог убрать.
    const chosen = 'toolsets:\n  - hermes-cli\n'

    expect(ensureTopLevelList(chosen, 'toolsets', ['hermes-cli', 'kanban'])).toEqual({
      text: chosen,
      changed: false,
      unexpectedStructure: false
    })
  })

  it('ключ с тем же концом имени за свой не принимается', () => {
    // В их же конфиге рядом лежит `known_builtin_toolsets:` — кэш самого ядра.
    const result = ensureTopLevelList('known_builtin_toolsets:\n  cli:\n    - web\n', 'toolsets', [
      'hermes-cli',
      'kanban'
    ])

    expect(result.changed).toBe(true)
    expect(result.text).toContain('known_builtin_toolsets:')
    expect(result.text).toContain('toolsets:\n  - hermes-cli\n')
  })

  it('файл без завершающего перевода строки не склеивается', () => {
    expect(ensureTopLevelList('model: x', 'toolsets', ['kanban']).text).toBe(
      'model: x\ntoolsets:\n  - kanban\n'
    )
  })
})

// Замечание D-67. SPEC HX19 исключает ответ агента вслух, а свежий профиль даёт
// модели набор `tts`. Точный выключатель у ядра один — `agent.disabled_toolsets`:
// он ВЫЧИТАЕТСЯ последним и не сносит остальное, в отличие от `platform_toolsets`,
// который однажды обрезал агента до 8 наборов из 19 (D-66).
describe('список внутри секции', () => {
  it('секции нет — добавляется секция со списком', () => {
    const result = ensureSectionList('model:\n  name: x\n', 'agent', 'disabled_toolsets', ['tts'])

    expect(result.changed).toBe(true)
    expect(result.text).toContain('agent:\n  disabled_toolsets:\n    - tts\n')
  })

  it('секция есть, ключа нет — список встаёт в неё', () => {
    const result = ensureSectionList(
      'agent:\n  run_budget_seconds: 3600\n',
      'agent',
      'disabled_toolsets',
      ['tts']
    )

    expect(result.changed).toBe(true)
    expect(result.text).toContain('  disabled_toolsets:\n    - tts')
    expect(result.text, 'соседний ключ цел').toContain('  run_budget_seconds: 3600')
  })

  it('свой список человека не трогается', () => {
    const chosen = 'agent:\n  disabled_toolsets:\n    - memory\n'

    expect(ensureSectionList(chosen, 'agent', 'disabled_toolsets', ['tts'])).toEqual({
      text: chosen,
      changed: false,
      unexpectedStructure: false
    })
  })

  it('секция-скаляр — файл оставляется как есть', () => {
    expect(ensureSectionList('agent: off\n', 'agent', 'disabled_toolsets', ['tts'])).toMatchObject({
      changed: false,
      unexpectedStructure: true
    })
  })
})

// Дефект D-129: `kanban` добавлен в наше умолчание `platform_toolsets.cli`, и
// профиль, где лежит прежнее умолчание, должен его получить — а выбор человека нет.
describe('замена нашего прежнего умолчания', () => {
  const OLD = ['hermes-cli', 'video']
  const NEW = ['hermes-cli', 'video', 'kanban']

  it('список равен прежнему умолчанию — заменяется новым, соседи целы', () => {
    const before =
      'platform_toolsets:\n  cli:\n    - hermes-cli\n    - video\n  telegram:\n    - web\nagent:\n  x: 1\n'
    const result = upgradeSectionList(before, 'platform_toolsets', 'cli', OLD, NEW)

    expect(result.changed).toBe(true)
    expect(result.text).toBe(
      'platform_toolsets:\n  cli:\n    - hermes-cli\n    - video\n    - kanban\n  telegram:\n    - web\nagent:\n  x: 1\n'
    )
  })

  it('человек поменял список — не трогается', () => {
    const chosen = 'platform_toolsets:\n  cli:\n    - hermes-cli\n    - video\n    - web\n'

    expect(upgradeSectionList(chosen, 'platform_toolsets', 'cli', OLD, NEW)).toEqual({
      text: chosen,
      changed: false,
      unexpectedStructure: false
    })
  })

  it('ключа нет — не трогается', () => {
    const text = 'platform_toolsets:\n  telegram:\n    - web\n'

    expect(upgradeSectionList(text, 'platform_toolsets', 'cli', OLD, NEW).changed).toBe(false)
  })
})

describe('поле на глубине три (vault.bitwarden.enabled, задача 3.B6г)', () => {
  it('нет секции — дописывает блок целиком', () => {
    const out = ensureNestedScalar('model:\n  default: x\n', 'vault', 'bitwarden', 'enabled', false)

    expect(out).toEqual({
      text: 'model:\n  default: x\nvault:\n  bitwarden:\n    enabled: false\n',
      changed: true,
      unexpectedStructure: false
    })
  })

  it('секция есть, подсекции нет — подсекция в начало секции, соседи целы', () => {
    const text = 'vault:\n  onepassword:\n    enabled: false\nother: 1\n'
    const out = ensureNestedScalar(text, 'vault', 'bitwarden', 'enabled', false)

    expect(out.text).toBe(
      'vault:\n  bitwarden:\n    enabled: false\n  onepassword:\n    enabled: false\nother: 1\n'
    )
  })

  it('подсекция без ключа — ключ дописывается в неё, а не в соседнюю', () => {
    const text = 'vault:\n  bitwarden:\n    binary_path: ""\n  onepassword:\n    account: ""\n'
    const out = ensureNestedScalar(text, 'vault', 'bitwarden', 'enabled', false)

    expect(out.text).toBe(
      'vault:\n  bitwarden:\n    enabled: false\n    binary_path: ""\n  onepassword:\n    account: ""\n'
    )
  })

  it('выбор человека не трогается, каким бы он ни был', () => {
    const text = 'vault:\n  bitwarden:\n    enabled: true\n'

    expect(ensureNestedScalar(text, 'vault', 'bitwarden', 'enabled', false)).toEqual({
      text,
      changed: false,
      unexpectedStructure: false
    })
  })

  it('подсекция потоком — чужая форма, файл как есть', () => {
    const text = 'vault:\n  bitwarden: {enabled: true}\n'

    expect(ensureNestedScalar(text, 'vault', 'bitwarden', 'enabled', false)).toEqual({
      text,
      changed: false,
      unexpectedStructure: true
    })
  })
})

describe('список на глубине три (tools.tool_search.defer, задача 3G.10)', () => {
  it('нет секции — блок целиком, элементы на своём отступе', () => {
    const out = ensureNestedList('model:\n  default: x\n', 'tools', 'tool_search', 'defer', [
      'a',
      'b'
    ])

    expect(out.text).toBe(
      'model:\n  default: x\ntools:\n  tool_search:\n    defer:\n      - a\n      - b\n'
    )
    expect(out.changed).toBe(true)
  })

  it('подсекция есть без ключа — список в неё, соседние ключи целы', () => {
    const text = 'tools:\n  tool_search:\n    enabled: auto\n  other: 1\n'
    const out = ensureNestedList(text, 'tools', 'tool_search', 'defer', ['a'])

    expect(out.text).toBe(
      'tools:\n  tool_search:\n    defer:\n      - a\n    enabled: auto\n  other: 1\n'
    )
  })

  it('ключ есть в любой форме — выбор человека, файл не трогается', () => {
    for (const text of [
      'tools:\n  tool_search:\n    defer: []\n',
      'tools:\n  tool_search:\n    defer:\n      - x\n'
    ]) {
      expect(ensureNestedList(text, 'tools', 'tool_search', 'defer', ['a'])).toEqual({
        text,
        changed: false,
        unexpectedStructure: false
      })
    }
  })
})

// Задача 3H.4: голос вне объёма целиком (SPEC HX19), и поле, оставшееся от
// прежней сборки или поставленное руками, переписывается — это граница, а не
// умолчание.
describe('поле, которое ставится всегда (wake_word.enabled, stt.enabled)', () => {
  it('ключ задан другим значением — переписан, соседи и комментарии секции целы', () => {
    const before =
      '# мой конфиг\nwake_word:\n  # фраза\n  phrase: "эй пилот"\n  enabled: true  # включил сам\nstt:\n  provider: local\n'
    const result = forceSectionScalar(before, 'wake_word', 'enabled', false)

    expect(result.changed).toBe(true)
    expect(result.text).toBe(
      '# мой конфиг\nwake_word:\n  # фраза\n  phrase: "эй пилот"\n  enabled: false\nstt:\n  provider: local\n'
    )
  })

  it('значение уже то — файл не трогается', () => {
    const text = 'stt:\n  enabled: false # так и надо\n'

    expect(forceSectionScalar(text, 'stt', 'enabled', false)).toEqual({
      text,
      changed: false,
      unexpectedStructure: false
    })
  })

  it('ключа нет — дописан в секцию; секции нет — блок в конец', () => {
    expect(forceSectionScalar('stt:\n  provider: local\n', 'stt', 'enabled', false).text).toBe(
      'stt:\n  enabled: false\n  provider: local\n'
    )
    expect(forceSectionScalar('model:\n  x: 1\n', 'stt', 'enabled', false).text).toBe(
      'model:\n  x: 1\nstt:\n  enabled: false\n'
    )
  })

  it('одноимённый ключ глубже — чужое поле, не трогается', () => {
    const before = 'stt:\n  local:\n    enabled: true\n'
    const result = forceSectionScalar(before, 'stt', 'enabled', false)

    expect(result.text).toBe('stt:\n  enabled: false\n  local:\n    enabled: true\n')
  })

  it('секция записана скаляром — файл оставлен как есть', () => {
    expect(forceSectionScalar('stt: off\n', 'stt', 'enabled', false).unexpectedStructure).toBe(true)
  })

  // T20.6: файл с CRLF (так пишет ядро на Windows) — ключ не дописывается вторым;
  // ядро 0.22 со строгим ruamel не стартует на повторе ключа.
  it('CRLF: ключ на месте — файл не меняется', () => {
    const crlf = 'stt:\r\n  enabled: false\r\nx: 1\r\n'
    expect(forceSectionScalar(crlf, 'stt', 'enabled', false)).toEqual({
      text: crlf,
      changed: false,
      unexpectedStructure: false
    })
  })

  it('CRLF: значение меняется на месте, конец строки сохраняется', () => {
    const crlf = 'stt:\r\n  enabled: true\r\nx: 1\r\n'
    expect(forceSectionScalar(crlf, 'stt', 'enabled', false).text).toBe(
      'stt:\r\n  enabled: false\r\nx: 1\r\n'
    )
  })

  it('повтор ключа, оставленный прежней сборкой, убирается', () => {
    const broken =
      'stt:\r\n  enabled: false\n  enabled: false\r\n  provider: local\r\nwake_word:\r\n'
    const fixed = forceSectionScalar(broken, 'stt', 'enabled', false)
    expect(fixed.changed).toBe(true)
    expect(fixed.text).toBe('stt:\r\n  enabled: false\r\n  provider: local\r\nwake_word:\r\n')
  })

  it('CRLF и комментарий у заголовка: секция узнаётся, вторая не заводится', () => {
    const crlf = 'stt: # голос\r\n  provider: local\r\n'
    expect(forceSectionScalar(crlf, 'stt', 'enabled', false).text).toBe(
      'stt: # голос\r\n  enabled: false\r\n  provider: local\r\n'
    )
  })
})

// Full review 2026-12-02 (L2).
describe('комментарий с первого столбца и отступ секции', () => {
  it('комментарий с первого столбца внутри секции не прячет ключ после него', () => {
    const text = 'agent:\n# note\n  max_turns: 90\nother: 1\n'
    const result = ensureSectionScalar(text, 'agent', 'max_turns', 60)
    expect(result.changed).toBe(false)
    expect(result.text).toBe(text)
    const forced = forceSectionScalar(text, 'agent', 'max_turns', 90)
    expect(forced.text.match(/max_turns/g)).toHaveLength(1)
  })

  it('ключ ложится с отступом самой секции', () => {
    const text = 'agent:\n    reasoning: low\n'
    expect(ensureSectionScalar(text, 'agent', 'max_turns', 60).text).toBe(
      'agent:\n    max_turns: 60\n    reasoning: low\n'
    )
    expect(forceSectionScalar(text, 'agent', 'reasoning', 'high').text).toBe(
      'agent:\n    reasoning: "high"\n'
    )
  })
})
