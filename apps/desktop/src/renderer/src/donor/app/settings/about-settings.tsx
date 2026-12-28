/**
 * Vendored from Hermes Desktop — do not refactor. See donor/README.md.
 * Source:  apps/desktop/src/app/settings/about-settings.tsx
 * Commit:  d8778557d325ba4ad5c7da02ec9717c7e7b72e66 (v1.1.2)
 * License: MIT — Copyright (c) 2025 Nous Research (LICENSE.donor)
 * Edits:
 *   [3] dropped the update-channel rows (`<UpdateChannelRow />`, client and backend,
 *       both shells) and the channel flag only they read — their release channels
 *       are SPEC HX4; our updater watches our own channel
 *   [3] the list of saved machines with «Update» for each gave way to their own version block
 *       and update card of the classic page: the core comes with our installer (SPEC HX4), and we keep no such list;
 *       without their link to their own release notes, with their «What's new» button from that list's row
 * (no other edits)
 */
import { useStore } from '@nanostores/react'
import { type ReactElement, useEffect, useState } from 'react'

import { Button } from '@/components/ui/button'
import { UpdateStatusCard, VersionBundleNotice, VersionHero } from '@/components/update-status'
import { hasVersionDetailRows, VersionDetails } from '@/components/version-details'
import type { DesktopVersionInfo } from '@/global'
import { useI18n } from '@/i18n'
import { RefreshCw } from '@/lib/icons'
import { $cloudOwnsUpdates } from '@/store/cloud-updates'
import { notifyError } from '@/store/notifications'
import { $connection } from '@/store/session'
import { usePortalShell } from '@/store/shell-variant'
import {
  $backendUpdateStatus,
  $desktopVersion,
  $prestageUpdates,
  $updateStatus,
  checkBackendUpdates,
  openUpdateOverlayFor,
  refreshDesktopVersion,
  refreshPrestagePreference,
  setPrestagePreference,
  type UpdateTarget
} from '@/store/updates'
import { sourceUpdateTrack } from '@/store/updates-channel'

import { SectionHeading, SettingsContent, ToggleRow } from './primitives'
import {
  SettingsCard,
  SettingsDisclosure,
  SettingsGroup,
  SettingsOverview,
  SettingsPageDescription
} from './settings-card'
import { SETTING_IDS, settingElementId } from './settings-manifest'
import { useSettingsPagesCopy } from './settings-pages-copy'
import { UninstallSection } from './uninstall-section'
import { useSettingDeepLink } from './use-setting-deep-link'

interface AboutSettingsProps {
  subpage?: string
}

export function AboutSettings({ subpage }: AboutSettingsProps = {}): ReactElement {
  // The redesign is one page (856:6778): uninstall follows the version card instead of its own subpage.
  const redesign = usePortalShell()
  useSettingDeepLink('about', page => subpage === undefined || page === subpage)

  if (subpage === 'uninstall') {
    return (
      <SettingsContent>
        <UninstallSection />
      </SettingsContent>
    )
  }

  return <AppUpdatesSettings includeUninstall={redesign || subpage === undefined} />
}

interface AppUpdatesSettingsProps {
  includeUninstall: boolean
}

function AppUpdatesSettings({ includeUninstall }: AppUpdatesSettingsProps): ReactElement {
  const { t } = useI18n()
  const redesign = usePortalShell()
  const version = useStore($desktopVersion)
  const connection = useStore($connection)
  const remote = connection?.mode === 'remote'
  // Hermes Cloud updates its agents itself: no checker, channel or Update button for what it owns.
  const cloudOwned = useStore($cloudOwnsUpdates)
  const showBackend = remote && !cloudOwned.backend
  const detailsTarget: UpdateTarget = showBackend && version?.platform === 'browser' ? 'backend' : 'client'

  // Refresh the running version when About opens or the active gateway changes.
  useEffect((): void => {
    void refreshDesktopVersion()
    void refreshPrestagePreference()

    if (showBackend) {
      void checkBackendUpdates()
    }
  }, [connection, showBackend])

  if (redesign) {
    return (
      <RedesignAbout
        clientOwned={cloudOwned.client}
        includeUninstall={includeUninstall}
        remote={remote}
        showBackend={showBackend}
        version={version}
      />
    )
  }

  return (
    <SettingsContent>
      <VersionHero version={version} />
      <div className="mx-auto mt-4 w-full max-w-2xl">
        {!cloudOwned.client && (
          <>
            <SectionHeading icon={RefreshCw} title={t.settings.about.updates} />
            <div className="grid gap-3" id={settingElementId(SETTING_IDS.about.updates)}>
              <UpdateStatusCard showReleaseNotes={false} target="client" version={version} />
              {/* EDIT [3]: their <UpdateChannelRow /> stood here — SPEC HX4. */}
              <PrestageUpdatesRow />
              {/* Client and remote backend updates are independent. Only the client has release notes. */}
              {showBackend && <UpdateStatusCard showReleaseNotes={false} target="backend" version={version} />}
            </div>
          </>
        )}
        {version && <VersionDetails target={detailsTarget} version={version} />}
        {includeUninstall && <UninstallSection />}
      </div>
    </SettingsContent>
  )
}

interface RedesignAboutProps {
  clientOwned: boolean
  includeUninstall: boolean
  remote: boolean
  showBackend: boolean
  version: DesktopVersionInfo | null
}

/** About & Updates: every saved machine once, in Settings ▸ Machines' order, each with its version
 *  and its own Update (This device's is the app's, with What's new), plus Update all; then the
 *  update channel and background-prepare rows, build details under Advanced, then uninstall.
 *  Applying an update still runs in the updates overlay. */
function RedesignAbout({ clientOwned, includeUninstall, remote, showBackend, version }: RedesignAboutProps): ReactElement {
  const { t } = useI18n()
  const pages = useSettingsPagesCopy()
  const clientStatus = useStore($updateStatus)
  const backendStatus = useStore($backendUpdateStatus)
  const prestage = useStore($prestageUpdates)
  const detailsTarget: UpdateTarget = showBackend && version?.platform === 'browser' ? 'backend' : 'client'
  const track = sourceUpdateTrack(detailsTarget === 'backend' ? backendStatus : clientStatus, detailsTarget)
  const hasPrestage = !clientOwned && Boolean(prestage?.supported)
  const showDetails = Boolean(
    version && hasVersionDetailRows(version, { channel: Boolean(track), showVersions: true })
  )

  return (
    <SettingsContent>
      <SettingsPageDescription>{pages.intro.about}</SettingsPageDescription>
      <SettingsOverview>
        {/* EDIT [3]: their <MachineVersionList /> stood here — SPEC HX4. */}
        <div className="grid gap-3" id={settingElementId(SETTING_IDS.about.updates)}>
          <VersionHero version={version} />
          {!clientOwned && <UpdateStatusCard showReleaseNotes={false} target="client" version={version} />}
          <Button className="justify-self-center" onClick={() => openUpdateOverlayFor('client')} size="sm" variant="outline">
            {pages.about.whatsNew}
          </Button>
        </div>
        {/* EDIT [3]: their client and backend <UpdateChannelRow />s stood here — SPEC HX4. */}
        {hasPrestage && (
          <SettingsGroup title={t.settings.about.updates}>
            <SettingsCard>
              <PrestageUpdatesRow />
            </SettingsCard>
          </SettingsGroup>
        )}
        {showDetails && version && (
          <SettingsDisclosure description={pages.about.detailsDesc} title={t.settings.sections.advanced}>
            <VersionDetails target={detailsTarget} version={version} />
          </SettingsDisclosure>
        )}
        {includeUninstall && <UninstallSection />}
      </SettingsOverview>
    </SettingsContent>
  )
}

function PrestageUpdatesRow(): ReactElement | null {
  const { t } = useI18n()
  const pref = useStore($prestageUpdates)
  const [pending, setPending] = useState(false)

  if (!pref?.supported) {
    return null
  }

  const change = async (enabled: boolean): Promise<void> => {
    setPending(true)

    try {
      await setPrestagePreference(enabled)
    } catch (error) {
      notifyError(error, t.settings.about.prestageFailed)
      void refreshPrestagePreference()
    } finally {
      setPending(false)
    }
  }

  return (
    <ToggleRow
      checked={pref.enabled}
      description={t.settings.about.prestageDesc}
      disabled={pending}
      label={t.settings.about.prestageTitle}
      onChange={on => void change(on)}
    />
  )
}
