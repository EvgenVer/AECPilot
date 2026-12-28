// What the core on another machine is told about this computer (task T132).
import type { UserDeviceDeclaration, UserDeviceState } from '../../shared/user-device'

/**
 * Off is the default here. The wire names both the agents that are on (`on_profiles`, core 1.1:
 * a profile made later is Off by itself) and, for a core that does not know that list, every
 * profile of that machine without a mode (`off_profiles`). Either way main judges each request.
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
    on_profiles: [...on.keys()].sort(),
    off_profiles: profiles.filter((name) => !on.has(name)).sort()
  }
}
