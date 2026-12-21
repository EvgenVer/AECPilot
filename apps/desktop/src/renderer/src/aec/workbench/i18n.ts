// Strings of the workbench windows: our catalog's `workbench` section, in the language
// the main window stored (same origin, same localStorage); a switch there reaches an open
// window through the browser's `storage` event. These windows mount no I18nProvider —
// their translator would drag the donor's gateway client in.

import { useMemo, useSyncExternalStore } from 'react'

import { translateAec } from '../../shared/i18n/aec-translate'
import { readStoredLocale } from '../../shared/i18n/config-client'

export type WorkbenchT = (key: string, ...args: unknown[]) => string

function followStorage(changed: () => void): () => void {
  window.addEventListener('storage', changed)
  return () => window.removeEventListener('storage', changed)
}

/** The interface language the main window stored, for dates and month names. */
export function useWorkbenchLocale(): string {
  return useSyncExternalStore(followStorage, () => readStoredLocale(window.localStorage))
}

export function useWorkbenchT(): WorkbenchT {
  const locale = useWorkbenchLocale()
  return useMemo(
    () =>
      (key: string, ...args: unknown[]) =>
        translateAec(locale as Parameters<typeof translateAec>[0], `workbench.${key}`, ...args),
    [locale]
  )
}

/** A day as the person reads it: «27 дек.», with the year when it is not this one. */
export function shortDay(date: string, locale: string): string {
  const day = new Date(`${date}T00:00:00Z`)
  if (Number.isNaN(day.getTime())) return date
  return day.toLocaleDateString(locale, {
    day: 'numeric',
    month: 'short',
    timeZone: 'UTC',
    ...(day.getUTCFullYear() === new Date().getFullYear() ? {} : { year: 'numeric' })
  })
}
