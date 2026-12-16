// What the core on another machine is told about this computer (task T132).
import type { UserDeviceDeclaration, UserDeviceState } from '../../shared/user-device'

/**
 * Off is the default here, and the wire names the agents it is Off for, so every profile of that
 * machine without a mode goes into `off_profiles`. A profile made later is not in the list until
 * the next declaration; its requests are refused by the authority all the same.
 */
export function userDeviceDeclaration(
  state: UserDeviceState,
  profiles: readonly string[],
  machine: null | string
): UserDeviceDeclaration {
  const on = new Map(
    Object.entries(state.agents).map(([key, mode]) => [
      (JSON.parse(key) as [string, string])[1],
      mode
    ])
  )
  if (on.size === 0) return { device_id: state.descriptor.device_id, mode: 'off' }
  return {
    ...state.descriptor,
    connection_id: machine ?? 'local',
    // Told for the record: main judges each action by the agent's own mode.
    mode: 'ask',
    off_profiles: profiles.filter((name) => !on.has(name)).sort()
  }
}
