// The choices of a setting in the window's language (task T154, UR85).
//
// Their window builds a choice from the value in the config: `non_interactive` → «Non
// Interactive». A value without a pair here keeps what their code built: names of services,
// voices and models are the same in every language.
import { activeAecLocale } from '../../shared/i18n/aec-translate'

const EFFORT: Record<string, string> = {
  none: 'Без рассуждений',
  minimal: 'Минимальная',
  low: 'Низкая',
  medium: 'Средняя',
  high: 'Высокая',
  xhigh: 'Очень высокая',
  max: 'Максимальная',
  ultra: 'Предельная'
}

const OPTIONS_RU: Record<string, Record<string, string>> = {
  'agent.image_input_mode': {
    auto: 'Автоматически',
    native: 'Отправлять модели',
    text: 'Описывать словами'
  },
  'agent.reasoning_effort': EFFORT,
  'agent.service_tier': {
    normal: 'Обычный',
    fast: 'Всегда быстрый',
    auto: 'Быстрое начало хода',
    cold: 'Только первый ход'
  },
  'approvals.mode': { manual: 'Ручной', smart: 'Умный', off: 'Выкл' },
  'code_execution.mode': { project: 'В папке проекта', strict: 'В отдельной папке' },
  'delegation.reasoning_effort': EFFORT,
  'terminal.backend': { local: 'Этот компьютер' },
  'updates.non_interactive_local_changes': { stash: 'Сохранить', discard: 'Отбросить' }
}

/** `label` — what their code built from the value. */
export function aecOptionLabel(schemaKey: string, option: string, label: string): string {
  if (activeAecLocale() !== 'ru' || !Object.hasOwn(OPTIONS_RU, schemaKey)) return label
  return OPTIONS_RU[schemaKey][option] ?? label
}
