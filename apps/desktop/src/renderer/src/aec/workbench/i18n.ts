// Strings of the workbench windows: our catalog's `workbench` section, in the language
// the main window stored (same origin, same localStorage). These windows mount no
// I18nProvider — their translator would drag the donor's gateway client in.

import { useMemo } from 'react'

import { translateAec } from '../../shared/i18n/aec-translate'
import { readStoredLocale } from '../../shared/i18n/config-client'

export type WorkbenchT = (key: string, ...args: unknown[]) => string

export function useWorkbenchT(): WorkbenchT {
  return useMemo(() => {
    const locale = readStoredLocale(window.localStorage)
    return (key: string, ...args: unknown[]) => translateAec(locale, `workbench.${key}`, ...args)
  }, [])
}

/** The interface language the main window stored, for dates and month names. */
export function useWorkbenchLocale(): string {
  return useMemo(() => readStoredLocale(window.localStorage), [])
}
