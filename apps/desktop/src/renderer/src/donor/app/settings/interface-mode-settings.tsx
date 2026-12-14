/**
 * Vendored from Hermes Desktop — do not refactor. See donor/README.md.
 * Source:  apps/desktop/src/app/settings/interface-mode-settings.tsx
 * Commit:  0d1146454c1f98757ec420f14ab480c29dc8367e (v1.0.3)
 * License: MIT — Copyright (c) 2025 Nous Research (LICENSE.donor)
 * Edits: none
 */
import { useStore } from '@nanostores/react'
import { createContext, useContext } from 'react'

import { SegmentedControl } from '@/components/ui/segmented-control'
import { useI18n } from '@/i18n'
import { triggerHaptic } from '@/lib/haptics'
import { $desktopMetricsGate } from '@/store/desktop-metrics'
import { $interfaceMode, INTERFACE_MODES, selectInterfaceMode } from '@/store/interface-mode'
import { $portalPreferred, PORTAL_SHELL_RELEASE_ENABLED, setPortalPreferred } from '@/store/shell-variant'

import { ListRow, ToggleRow } from './primitives'
import { SETTING_IDS, settingElementId } from './settings-manifest'

interface InterfaceModeFeedbackState {
  showFeedback: boolean
  setShowFeedback: (show: boolean) => void
}

export const InterfaceModeFeedbackContext = createContext<InterfaceModeFeedbackState | null>(null)

export function RedesignedInterfaceToggle() {
  const { t } = useI18n()
  const preferred = useStore($portalPreferred)
  const ids = SETTING_IDS.appearance
  const metricsGate = useStore($desktopMetricsGate)
  const feedback = useContext(InterfaceModeFeedbackContext)

  if (!PORTAL_SHELL_RELEASE_ENABLED) {
    return null
  }

  return (
    <ToggleRow
      checked={preferred}
      description={t.simplifiedAgents.description}
      id={settingElementId(ids.simplifiedAgents)}
      label={t.simplifiedAgents.title}
      onChange={enabled => {
        setPortalPreferred(enabled)
        feedback?.setShowFeedback(preferred && !enabled && metricsGate === 'on')
      }}
    />
  )
}

export function InterfaceModeSettings({ includeShellToggle = true }: { includeShellToggle?: boolean } = {}) {
  const { t } = useI18n()
  const mode = useStore($interfaceMode)
  const ids = SETTING_IDS.appearance

  return (
    <>
      {includeShellToggle && <RedesignedInterfaceToggle />}
      <ListRow
        action={
          <SegmentedControl
            onChange={id => {
              triggerHaptic('selection')
              selectInterfaceMode(id)
            }}
            options={INTERFACE_MODES.map(id => ({ id, label: t.interfaceMode[id].label }))}
            value={mode}
          />
        }
        description={t.interfaceMode.hint}
        id={settingElementId(ids.interfaceMode)}
        title={t.interfaceMode.title}
      />
    </>
  )
}
