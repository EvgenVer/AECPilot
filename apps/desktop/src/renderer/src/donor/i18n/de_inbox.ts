/**
 * Vendored from Hermes Desktop — do not refactor. See donor/README.md.
 * Source:  apps/desktop/src/i18n/de_inbox.ts
 * Commit:  0d1146454c1f98757ec420f14ab480c29dc8367e (v1.0.3)
 * License: MIT — Copyright (c) 2025 Nous Research (LICENSE.donor)
 * Edits: none
 */
import type { InboxCopy } from './types_inbox'

export const deInbox: InboxCopy = {
  title: 'Posteingang',
  unreadCount: (count: number) => `${count} ungelesen`,
  loading: 'Posteingang wird geladen…',
  loadFailed: 'Posteingang konnte nicht geladen werden',
  emptyTitle: 'Noch keine Ergebnisse',
  emptyDesc:
    'Dieser Posteingang zeigt Ergebnisse, die die geplanten Jobs dieses Profils hierher senden. Die Zustellungseinstellungen und letzten Läufe eines Jobs finden Sie unter Geplante Jobs.',
  running: 'Läuft',
  unread: 'Ungelesen',
  noPreview: 'Ohne Antwort beendet.',
  refresh: 'Aktualisieren',
  refreshing: 'Wird aktualisiert…',
  markReadFailed: 'Ergebnis konnte nicht als gelesen markiert werden',
  newResultsTitle: (count: number) => `${count} neue Ergebnisse geplanter Jobs`,
  newResultsBody: 'Öffne den Posteingang, um sie zu lesen.'
}
