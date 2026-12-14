/**
 * Vendored from Hermes Desktop — do not refactor. See donor/README.md.
 * Source:  apps/desktop/src/i18n/types_personalities.ts
 * Commit:  0d1146454c1f98757ec420f14ab480c29dc8367e (v1.0.3)
 * License: MIT — Copyright (c) 2025 Nous Research (LICENSE.donor)
 * Edits: none
 */
// Settings > Chat (and an agent's Chat page): the personality picker's "Custom…" entry and the
// dialog that creates, edits and deletes a user-defined personality; `Translations.settings.personalities`.
export interface PersonalitiesTranslations {
  /** The picker entry that opens the create dialog. */
  custom: string
  edit: string
  delete: string
  createTitle: string
  editTitle: (name: string) => string
  dialogDescription: string
  name: string
  namePlaceholder: string
  nameHint: string
  description: string
  descriptionPlaceholder: string
  optional: string
  systemPrompt: string
  systemPromptPlaceholder: string
  errors: {
    nameRequired: string
    nameInvalid: string
    nameTaken: string
    promptRequired: string
  }
  cancel: string
  create: string
  save: string
  deleteTitle: (name: string) => string
  deleteDescription: string
  /** Shown instead of a working Delete when the agent's backend cannot remove a config entry. */
  deleteUnsupported: string
}
