/**
 * What is saved for «Работа агента на этом компьютере» (task T132): each agent's mode and this
 * install's id. One JSON file in the app's data folder; a missing or broken file reads as a fresh
 * install, that is, Off for everyone.
 *
 * Ported from Hermes Desktop: apps/desktop/electron/user-device/settings.ts at
 * 0d1146454c1f98757ec420f14ab480c29dc8367e (v1.0.3), MIT — Copyright (c) 2025 Nous Research.
 * Edits: the default an entry is dropped at is Off (UR73); the file is replaced whole, never half-written.
 */
import { randomUUID } from 'node:crypto'
import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'

import {
  DEFAULT_USER_DEVICE_MODE,
  isUserDeviceMode,
  type UserDeviceMode
} from '../../shared/user-device'

export interface UserDeviceSettings {
  agents: Record<string, UserDeviceMode>
  deviceId: string
}

export const USER_DEVICE_FILE = 'user-device.json'

function readRaw(file: string): Record<string, unknown> {
  try {
    const parsed: unknown = JSON.parse(readFileSync(file, 'utf8'))
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : {}
  } catch {
    return {}
  }
}

/** A key is the JSON pair `[machine, profile]` (`userDeviceAgentKey`). */
function isAgentKey(key: string): boolean {
  try {
    const parsed: unknown = JSON.parse(key)
    return (
      Array.isArray(parsed) &&
      parsed.length === 2 &&
      parsed.every((part) => typeof part === 'string' && part !== '')
    )
  } catch {
    return false
  }
}

function readAgents(raw: unknown): Record<string, UserDeviceMode> {
  if (!raw || typeof raw !== 'object') return {}
  const agents: Record<string, UserDeviceMode> = {}
  for (const [key, mode] of Object.entries(raw)) {
    if (isAgentKey(key) && isUserDeviceMode(mode) && mode !== DEFAULT_USER_DEVICE_MODE) {
      agents[key] = mode
    }
  }
  return agents
}

/** The saved settings; makes and saves an id the first time there is none. */
export function readUserDeviceSettings(file: string): UserDeviceSettings {
  const raw = readRaw(file)
  const agents = readAgents(raw.agents)
  if (typeof raw.deviceId === 'string' && /^[a-z0-9-]{8,64}$/.test(raw.deviceId)) {
    return { agents, deviceId: raw.deviceId }
  }
  const settings = { agents, deviceId: randomUUID() }
  writeUserDeviceSettings(file, settings)
  return settings
}

export function writeUserDeviceSettings(file: string, settings: UserDeviceSettings): void {
  mkdirSync(dirname(file), { recursive: true })
  const draft = `${file}.tmp`
  writeFileSync(draft, JSON.stringify(settings, null, 2), 'utf8')
  renameSync(draft, file)
}
