/**
 * Vendored from Hermes Desktop — do not refactor. See donor/README.md.
 * Source:  apps/desktop/src/i18n/ru_personalities.ts
 * Commit:  0d1146454c1f98757ec420f14ab480c29dc8367e (v1.0.3)
 * License: MIT — Copyright (c) 2025 Nous Research (LICENSE.donor)
 * Edits: none
 */
import type { PersonalitiesTranslations } from './types_personalities'

export const ruPersonalities: PersonalitiesTranslations = {
  custom: 'Своя…',
  edit: 'Изменить',
  delete: 'Удалить',
  createTitle: 'Новая личность',
  editTitle: name => `Изменить ${name}`,
  dialogDescription:
    'Сохраняется у агента, к которому относятся эти настройки. Новые чаты используют её, пока она выбрана.',
  name: 'Имя',
  namePlaceholder: 'например, poet',
  nameHint: 'Одно слово: буквы, цифры, - или _. Переключайтесь на неё в любом чате через /personality.',
  description: 'Описание',
  descriptionPlaceholder: 'Короткая заметка для списков личностей',
  optional: 'необязательно',
  systemPrompt: 'Системный промпт',
  systemPromptPlaceholder: 'Опишите, как Hermes должен говорить и вести себя.',
  errors: {
    nameRequired: 'Введите имя.',
    nameInvalid: 'Используйте одно слово: буквы, цифры, - или _.',
    nameTaken: 'Личность с таким именем уже есть.',
    promptRequired: 'Введите системный промпт.'
  },
  cancel: 'Отмена',
  create: 'Создать',
  save: 'Сохранить',
  deleteTitle: name => `Удалить личность ${name}?`,
  deleteDescription: 'Если она выбрана, новые чаты снова начнутся без личности.',
  deleteUnsupported:
    'Этот агент не может удалять личности отсюда: его Hermes устарел или его конфигурацией управляет пакетный менеджер. Удалите запись там, где хранится его конфигурация.'
}
