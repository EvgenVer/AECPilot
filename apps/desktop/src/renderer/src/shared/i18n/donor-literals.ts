// `aecLit('Their English text', …values)` — the string in the window's language.
//
// Hermes 1.0.3 writes a few hundred strings straight into its components instead
// of its catalogs, so the Russian window showed them in English (task T124,
// edit [2] of the donor zone). Tables evaluated when a module loads are wrapped
// where they are SHOWN, not where they are declared: the language is not known
// that early, and it can change.
import { activeAecLocale } from './aec-translate'
import { DONOR_LITERALS_RU } from './donor-literals-ru'

/** A text without a pair comes back as it is: a theme from a plugin, a file name. */
export function aecLit(text: string, ...values: unknown[]): string {
  const template =
    activeAecLocale() === 'ru' && Object.hasOwn(DONOR_LITERALS_RU, text)
      ? DONOR_LITERALS_RU[text]
      : text
  return values.length === 0
    ? template
    : template.replace(/\{(\d+)\}/g, (_, index) => String(values[Number(index)] ?? ''))
}

/** Their catalog feed names a trust tier or a category by a key and builds the label from it. */
const CATALOG_KEYS_RU: Record<string, string> = {
  official: 'Официальный',
  verified: 'Проверенный',
  community: 'Сообщество',
  bundled: 'Встроенный',
  'built-in': 'Встроенный',
  desktop: 'Рабочий стол',
  memory: 'Память',
  platform: 'Мессенджеры',
  web: 'Веб и браузер',
  tools: 'Инструменты',
  voice: 'Голос',
  automation: 'Автоматизация',
  models: 'Модели',
  general: 'Общее'
}

/** The label of a feed key; a key we do not know keeps the label their code built. */
export function aecCatalogLabel(key: string, label: string): string {
  return activeAecLocale() === 'ru' && Object.hasOwn(CATALOG_KEYS_RU, key)
    ? CATALOG_KEYS_RU[key]
    : label
}

/** The core names the person's own server «Custom endpoint»; every other provider name is a brand. */
export function aecProviderName(name: string): string {
  return activeAecLocale() === 'ru' && name === 'Custom endpoint' ? 'Свой адрес модели' : name
}
