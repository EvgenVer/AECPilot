/**
 * Vendored from Hermes Desktop — do not refactor. See donor/README.md.
 * Source:  apps/desktop/src/app/settings/voice-desktop-rows.tsx
 * Commit:  0d1146454c1f98757ec420f14ab480c29dc8367e (v1.0.3)
 * License: MIT — Copyright (c) 2025 Nous Research (LICENSE.donor)
 * Edits: none
 */
import { useStore } from '@nanostores/react'

import { useI18n } from '@/i18n'
import { $autoSpeakReplies, setAutoSpeakReplies } from '@/store/voice-prefs'

import { ListRow, ToggleRow } from './primitives'
import { SettingsCard } from './settings-card'

type VoiceDesktopRow = 'readAloud' | 'recordingShortcut'

/** Which voice tab each Desktop-only row belongs to: the read-aloud switch introduces the
 *  text-to-speech settings (its copy points at "Read Responses Aloud" below it), the recording
 *  shortcut belongs with voice conversation. A page drawn without a tab keeps both. */
const ROWS_BY_SUBPAGE: Record<string, readonly VoiceDesktopRow[]> = {
  conversation: ['recordingShortcut'],
  speech: ['readAloud']
}

const ALL_ROWS: readonly VoiceDesktopRow[] = ['readAloud', 'recordingShortcut']

/** Desktop's own rows on app Settings → Voice, each on its own tab rather than repeated above
 *  every tab's settings. */
export function VoiceDesktopRows({ subpage }: { subpage?: string }) {
  const { t } = useI18n()
  const c = t.settings.config
  const readAloud = useStore($autoSpeakReplies)
  const rows = subpage === undefined ? ALL_ROWS : (ROWS_BY_SUBPAGE[subpage] ?? [])

  if (rows.length === 0) {
    return null
  }

  return (
    <SettingsCard>
      {/* Desktop's own read-aloud switch: the same preference as the composer's toggle, for
          every window and profile. voice.auto_tts below stays the messaging/CLI setting of
          the profile being edited (#119885). */}
      {rows.includes('readAloud') && (
        <ToggleRow
          checked={readAloud}
          description={c.desktopReadAloudDesc}
          label={c.desktopReadAloudTitle}
          onChange={on => void setAutoSpeakReplies(on)}
        />
      )}
      {rows.includes('recordingShortcut') && (
        <ListRow description={c.voiceShortcutHintDesc} title={c.voiceShortcutHintTitle} />
      )}
    </SettingsCard>
  )
}
