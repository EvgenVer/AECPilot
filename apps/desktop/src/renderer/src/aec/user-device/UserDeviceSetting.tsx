/**
 * Whether an agent on another machine may act on this computer: off, ask every time, always (task T132, UR73). Ours, ported from Hermes Desktop v1.0.3
 * (`app/agent-settings/user-device-setting.tsx`, MIT); why it left the donor zone — `./store.ts`.
 */
import { useStore } from '@nanostores/react'
import { useEffect } from 'react'

import { reachesOtherMachine } from '@/api/client'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue
} from '@/components/ui/select'
import type { HermesConnection } from '@/global'
import { useI18n } from '@/i18n'
import { AlertCircle } from '@/lib/icons'
import { cn } from '@/lib/utils'
import { $connectionsRegistry } from '@/store/connection-registry-state'
import { $fleetRoster, agentBackendProfile, refreshFleetRoster } from '@/store/fleet-roster'
import { notifyError } from '@/store/notifications'
import { $connection } from '@/store/session'
import { usePortalShell } from '@/store/shell-variant'

import {
  agentUserDeviceMode,
  USER_DEVICE_MODES,
  type UserDeviceMode,
  type UserDeviceState
} from '../../../../shared/user-device'
import type { AgentRouteOwner } from '../../donor/app/agent-settings/data'
import { agentMachine } from '../../donor/app/agent-settings/landing'
import { CONTROL_TEXT } from '../../donor/app/settings/constants'
import { ListRow } from '../../donor/app/settings/primitives'
import { SettingsCard, SettingsGroup } from '../../donor/app/settings/settings-card'
import { useAecT } from '../../shared/i18n'
import { $userDevice, loadUserDevice, setUserDeviceMode, userDeviceBridge } from './store'

/** A registry connection other than This device is another machine; so is a primary configured
 *  without a registry entry (an env-set remote URL), whose agents are spelled `local` too. */
function agentOnAnotherMachine(owner: AgentRouteOwner, primary: HermesConnection | null): boolean {
  if (agentMachine(owner.connectionId) !== 'local') {
    return true
  }

  return Boolean(primary && !primary.connectionId && reachesOtherMachine(primary))
}

const OS_LABEL: Record<UserDeviceState['descriptor']['os'], string> = {
  linux: 'Linux',
  macos: 'macOS',
  windows: 'Windows'
}

/** The shell's name, not its path: `C:\Program Files\Git\bin\bash.exe` reads as Git Bash. */
function shellName(state: UserDeviceState): string {
  const { os, shell } = state.descriptor

  return os === 'windows' ? 'Git Bash' : shell.split('/').pop() || shell
}

/** What this computer offers: OS + shell, the Git Bash fix when Windows has none, computer use.
 *  The redesign sets the environment line (OS, shell, computer use) in mono under the description,
 *  on the card's own footer line; classic keeps its caption text. */
function UserDeviceStatus({ state }: { state: UserDeviceState }) {
  const { t } = useI18n()
  const copy = t.settings.gateway.userDevice
  const redesign = usePortalShell()
  const { descriptor } = state
  const missingShell = !descriptor.shell_available
  const shell = missingShell ? '—' : shellName(state)
  const warning = missingShell && (
    <p
      className="m-0 flex items-start gap-1.5 text-warning"
      data-slot="user-device-warning"
      role="alert"
    >
      <AlertCircle className="mt-0.5 size-3.5 shrink-0" />
      {copy.noGitBash}
    </p>
  )

  if (redesign) {
    return (
      <div className="grid gap-1" data-slot="user-device-status">
        <p className="m-0 font-mono text-[length:var(--portal-type-ui-size)] text-(--portal-text-tertiary)">
          {copy.status(descriptor.os_version || OS_LABEL[descriptor.os], shell)}
          {' · '}
          {descriptor.computer_use ? copy.computerUseOn : copy.computerUseOff}
        </p>
        {warning}
      </div>
    )
  }

  return (
    <div
      className="grid gap-1 text-[length:var(--conversation-caption-font-size)]"
      data-slot="user-device-status"
    >
      <p className="m-0 text-(--ui-text-secondary)">
        {copy.status(descriptor.os_version || OS_LABEL[descriptor.os], shell)}
        {' · '}
        {descriptor.computer_use ? copy.computerUseOn : copy.computerUseOff}
      </p>
      {warning}
    </div>
  )
}

/** One agent's setting, or null where it does not apply: for an agent on this computer (it already
 *  acts here) and until main has reported the setting. */
export function useAgentUserDevice(owner: AgentRouteOwner) {
  const { t } = useI18n()
  const state = useStore($userDevice)
  const primary = useStore($connection)
  const roster = useStore($fleetRoster)
  const registry = useStore($connectionsRegistry)
  const available = Boolean(userDeviceBridge()) && agentOnAnotherMachine(owner, primary)
  // Keyed by the profile the backend names on its requests; unknown (null) until the connection
  // registry loads, and nothing is saved until then.
  const agent = {
    connectionId: owner.connectionId,
    profile: agentBackendProfile(owner, roster, registry)
  }

  useEffect(() => {
    if (available) {
      void loadUserDevice()
      void refreshFleetRoster()
    }
  }, [available])

  if (!available || !state) {
    return null
  }

  return {
    describe: (text: string) => text,
    mode: agentUserDeviceMode(state, agent),
    /** Theirs marks an agent nobody answered for; ours is plainly Off. */
    notAsked: false,
    pending: agent.profile === null,
    setMode: (mode: UserDeviceMode) =>
      void setUserDeviceMode(agent, mode).catch((error) =>
        notifyError(error, t.settings.gateway.userDevice.failed)
      ),
    state
  }
}

/** Three modes under the name their Overview row imports. */
export function UserDeviceSwitch({
  device,
  label
}: {
  device: NonNullable<ReturnType<typeof useAgentUserDevice>>
  /** The title of the row it sits on: its accessible name. */
  label: string
}) {
  const aec = useAecT()

  return (
    <Select
      disabled={device.pending}
      onValueChange={(value) => device.setMode(value as UserDeviceMode)}
      value={device.mode}
    >
      <SelectTrigger
        aria-label={label}
        className={cn('min-w-44', CONTROL_TEXT)}
        data-slot="user-device-mode"
      >
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {USER_DEVICE_MODES.map((mode) => (
          <SelectItem key={mode} value={mode}>
            {aec(`userDevice.modes.${mode}`)}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  )
}

/** Agent settings ▸ Safety ▸ This computer. */
export function AgentUserDeviceSetting({ owner }: { owner: AgentRouteOwner }) {
  const { t } = useI18n()
  const copy = t.settings.gateway.userDevice
  const redesign = usePortalShell()
  const device = useAgentUserDevice(owner)

  if (!device) {
    return null
  }

  return (
    <SettingsGroup title={copy.section}>
      <SettingsCard>
        <ListRow
          action={<UserDeviceSwitch device={device} label={copy.title} />}
          below={<UserDeviceStatus state={device.state} />}
          description={copy.description}
          title={copy.title}
          wide={redesign}
        />
      </SettingsCard>
    </SettingsGroup>
  )
}
