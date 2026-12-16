/**
 * What this computer looks like to an agent on another machine (task T132, UR73): OS, the shell its
 * commands run in, the directories in that shell's spelling, and whether screen control is installed.
 *
 * Ported from Hermes Desktop:
 * Source:  apps/desktop/electron/user-device/descriptor.ts
 * Commit:  0d1146454c1f98757ec420f14ab480c29dc8367e (v1.0.3)
 * License: MIT — Copyright (c) 2025 Nous Research (shipped in THIRD-PARTY-NOTICES.txt with the core)
 * Edits:
 *   - Git Bash is looked for in our delivery first (the core's tools, or the copy an «only the app»
 *     install keeps), then where Git for Windows installs itself;
 *   - macOS and Linux branches are dropped: the program ships for Windows (PRODUCT), and
 *     anywhere else commands are refused as «no shell».
 */
import { execFileSync } from 'node:child_process'
import { readdirSync, statSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'

import type { UserDeviceState } from '../../shared/user-device'

export interface DeviceHost {
  platform: NodeJS.Platform
  arch: string
  hostname: string
  username: string
  home: string
  tmpdir: string
  /** `os.release()`: the NT build string. */
  release: string
  /** `os.version()`: the product name («Windows 10 Pro»). */
  version: string
  env: NodeJS.ProcessEnv
  appVersion: string
  /** The folder the program is installed in. */
  appRoot: string
  /** Where the core's package manager puts `cua-driver`. */
  toolsDirs: string[]
  isFile: (file: string) => boolean
  readdir: (dir: string) => string[]
  findOnPath: (command: string) => null | string
}

export function realDeviceHost(
  given: Pick<DeviceHost, 'appRoot' | 'appVersion' | 'toolsDirs'>
): DeviceHost {
  return {
    arch: process.arch,
    env: process.env,
    findOnPath,
    home: os.homedir(),
    hostname: os.hostname(),
    isFile: (file) => {
      try {
        return statSync(file).isFile()
      } catch {
        return false
      }
    },
    platform: process.platform,
    readdir: (dir) => {
      try {
        return readdirSync(dir)
      } catch {
        return []
      }
    },
    release: os.release(),
    tmpdir: os.tmpdir(),
    username: os.userInfo().username,
    version: os.version(),
    ...given
  }
}

function findOnPath(command: string): null | string {
  try {
    const found = execFileSync('where.exe', [command], {
      encoding: 'utf8',
      timeout: 5000,
      windowsHide: true
    })
    return found.split(/\r?\n/)[0]?.trim() || null
  } catch {
    return null
  }
}

/** Windows 11 still reports «Windows 10» in its product name; build 22000+ is 11. */
function windowsVersion(host: DeviceHost): string {
  const build = Number(host.release.split('.')[2] || 0)
  const product = (host.version || 'Windows').trim()
  const named = build >= 22000 ? product.replace(/^Windows 10\b/, 'Windows 11') : product
  return `${named} (build ${host.release})`
}

/** Git for Windows keeps git.exe in `<root>\cmd` (or `<root>\bin`) and bash.exe in `<root>\bin`. */
const bashBesideGit = (gitExe: string): string =>
  path.win32.join(path.win32.dirname(path.win32.dirname(gitExe)), 'bin', 'bash.exe')

/** The folder an «only the app» install keeps from the core: Git alone (`build/installer.nsh`). */
export const DEVICE_GIT_DIR = 'device-git'

/** Git Bash, or null. A bare `bash.exe` on PATH is never taken: System32's is WSL. */
export function gitBash(host: DeviceHost): null | string {
  if (host.platform !== 'win32') return null
  const coreTools = path.join(host.appRoot, 'runtime', 'core', 'tools')
  const shipped = host
    .readdir(coreTools)
    .filter((name) => name.startsWith('git-'))
    .map((name) => path.join(coreTools, name))
  const roots = [
    ...shipped,
    path.join(host.appRoot, 'runtime', DEVICE_GIT_DIR),
    ...[host.env.ProgramFiles, host.env['ProgramFiles(x86)']].map(
      (dir) => dir && path.join(dir, 'Git')
    ),
    host.env.LOCALAPPDATA && path.join(host.env.LOCALAPPDATA, 'Programs', 'Git')
  ].filter((root): root is string => Boolean(root))
  const found = roots.map((root) => path.join(root, 'bin', 'bash.exe')).find(host.isFile)
  if (found) return found
  const onPath = host.findOnPath('git.exe')
  const beside = onPath ? bashBesideGit(onPath) : ''
  return beside && host.isFile(beside) ? beside : null
}

/** `C:\Users\me` → `/c/Users/me`, the spelling Git Bash uses. */
export function shellPath(nativePath: string): string {
  const match = /^([A-Za-z]):[\\/]?(.*)$/.exec(nativePath)
  if (!match) return nativePath.replace(/\\/g, '/')
  const rest = match[2].replace(/\\/g, '/').replace(/\/$/, '')
  return `/${match[1].toLowerCase()}${rest ? `/${rest}` : ''}`
}

/** Screen control: the newest copy the core's package manager installed, else one on PATH. */
export function findCuaDriver(host: DeviceHost): null | string {
  for (const root of host.toolsDirs) {
    const found = host
      .readdir(root)
      .filter((entry) => entry.startsWith('cua-driver-'))
      .sort((a, b) => b.localeCompare(a, undefined, { numeric: true }))
      .map((entry) => path.join(root, entry, 'cua-driver.exe'))
      .find(host.isFile)
    if (found) return found
  }
  return host.findOnPath('cua-driver.exe')
}

export interface DeviceFacts {
  descriptor: UserDeviceState['descriptor']
  /** The shell to start; null — commands cannot run here. */
  shell: null | string
  cuaDriver: null | string
}

export function detectDeviceFacts(host: DeviceHost, deviceId: string): DeviceFacts {
  const shell = gitBash(host)
  const cuaDriver = host.platform === 'win32' ? findCuaDriver(host) : null
  return {
    cuaDriver,
    descriptor: {
      app_version: host.appVersion,
      arch: host.arch,
      computer_use: cuaDriver !== null,
      cwd: shellPath(host.home),
      device_id: deviceId,
      home: host.home,
      hostname: host.hostname,
      os: host.platform === 'win32' ? 'windows' : host.platform === 'darwin' ? 'macos' : 'linux',
      os_version: windowsVersion(host),
      shell: shell ?? 'Git Bash (not installed)',
      shell_available: shell !== null,
      temp_dir: shellPath(host.tmpdir),
      username: host.username
    },
    shell
  }
}
