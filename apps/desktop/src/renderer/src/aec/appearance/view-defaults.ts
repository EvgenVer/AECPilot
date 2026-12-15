// Свои умолчания нового вида (задача T124, SPEC UR67): цвет — оранжевый, как узел в знаке
// AECPilot; режим — «Простой».
//
// ПОЧЕМУ ЗАСЕВ, А НЕ ПРАВКА ИХ УМОЛЧАНИЙ. Их умолчания — синий (`store/portal-accent.ts`) и
// «Расширенный» (`store/interface-mode.ts`), и оба пишутся отсутствием ключа: «ничего не
// выбрано» и «выбрано их умолчание» в хранилище неотличимы. Поэтому засев делается один раз на
// установку и помечается своим флагом: человек, который потом сам выберет синий или подробный
// режим, их и сохранит. Перекрасить синий токен в нашем слое стилей было бы хуже — синяя плашка
// в выборе цвета давала бы оранжевое окно.
//
// ПОЧЕМУ ДО ИХ МОДУЛЕЙ. Их хранилища читают ключи на загрузке модуля, как тема
// (`system-theme-default.ts`); засев позже дал бы их умолчания на первом запуске.

/** Их ключи (`PORTAL_ACCENT_KEY`, `INTERFACE_MODE_STORAGE_KEY`) и наши значения. */
const SEEDS: ReadonlyArray<readonly [key: string, value: string]> = [
  ['hermes.desktop.portalAccent.v1', 'orange'],
  ['hermes.desktop.interfaceMode.v1', 'simple']
]

/** Наш флаг: засев уже был на этой установке. */
export const VIEW_DEFAULTS_SEEDED_KEY = 'aecpilot.viewDefaultsSeeded.v1'

/** Засевает умолчания, если на этой установке засева ещё не было. Ключ, который человек уже
 * выбрал, не трогает. Возвращает число засеянных ключей — для теста. */
export function seedViewDefaults(storage: Storage = window.localStorage): number {
  try {
    if (storage.getItem(VIEW_DEFAULTS_SEEDED_KEY) !== null) return 0
    let seeded = 0
    for (const [key, value] of SEEDS) {
      if (storage.getItem(key) !== null) continue
      storage.setItem(key, value)
      seeded += 1
    }
    storage.setItem(VIEW_DEFAULTS_SEEDED_KEY, '1')
    return seeded
  } catch {
    // Хранилище недоступно — их модули возьмут свои умолчания.
    return 0
  }
}

seedViewDefaults()
