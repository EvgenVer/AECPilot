// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import {
  summarizeToolRun,
  toolPresentVerb
} from '../../donor/components/assistant-ui/tool/run-summary'
import { bindAecLocale } from './aec-translate'

const call = (toolName: string, args: unknown = {}, result: unknown = {}): never =>
  ({ args, completedAt: 1, result, toolCallId: toolName, toolName }) as never

describe('the line that stands for a run of tool calls', () => {
  beforeEach(() => bindAecLocale(() => 'ru'))
  afterEach(() => bindAecLocale(() => 'ru'))

  it('is Russian with the right plural', () => {
    const files = [call('read_file'), call('read_file'), call('read_file')]
    expect(summarizeToolRun([...files, call('terminal')], false)).toBe(
      'Просмотрено: 3 файла, выполнено: 1 команда'
    )
    expect(
      summarizeToolRun([call('write_file', { path: 'Отчёт КР/Отчёт агента.md' })], false)
    ).toBe('Изменено: Отчёт агента.md')
  })

  it('names what is going on while the run is live', () => {
    expect(toolPresentVerb('web_search')).toBe('Ищет')
    expect(summarizeToolRun([call('web_search'), call('web_search')], false)).toBe(
      'Поиск: 2 запроса'
    )
  })

  it('stays theirs in English', () => {
    bindAecLocale(() => 'en')
    expect(summarizeToolRun([call('terminal')], false)).toBe('Ran 1 command')
  })
})
