/**
 * The door of an AECPilot server (task T131, decision 0030): a command file in the home folder that
 * runs this installation's core. A client that logged in over SSH asks it for the running gateway
 * and for one-use tickets (`ssh-gateway-pure.ts`). It holds no secret — only paths — and gives
 * nothing a login of the same Windows user did not already have.
 *
 * Written at every start of the server: the installation may have moved.
 */

import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join, resolve } from 'node:path'

import { SERVER_DOOR_DIR, SERVER_DOOR_FILE } from './ssh-gateway-pure'

export interface DoorPaths {
  hermesBin: string
  hermesHome: string
  lockDir: string
}

/** Folders whose Windows variable an SSH login has too; the longest match wins. They keep a
 *  non-Latin user name out of the file: cmd reads a batch file in the console's code page. */
const KNOWN_FOLDERS = ['LOCALAPPDATA', 'APPDATA', 'USERPROFILE'] as const

/** A path as a batch file holds it. */
export function batchPath(path: string, env: NodeJS.ProcessEnv): string {
  for (const name of KNOWN_FOLDERS) {
    const folder = env[name]?.replace(/[\\/]+$/, '')
    if (!folder || !path.toLowerCase().startsWith(`${folder.toLowerCase()}\\`)) continue
    return `%${name}%${path.slice(folder.length).split('%').join('%%')}`
  }
  return path.split('%').join('%%')
}

export function doorScript(paths: DoorPaths, env: NodeJS.ProcessEnv): string {
  const at = (path: string): string => batchPath(path, env)
  return [
    '@echo off',
    'rem Written by the AECPilot server at every start. Clients that connect over SSH call it.',
    'setlocal',
    // For an installation folder with non-Latin letters: this file is UTF-8.
    'chcp 65001 >nul 2>nul',
    `set "HERMES_HOME=${at(paths.hermesHome)}"`,
    `set "HERMES_GATEWAY_LOCK_DIR=${at(paths.lockDir)}"`,
    'set "GATEWAY_MULTIPLEX_PROFILES=true"',
    'set "PYTHONIOENCODING=utf-8"',
    'set "PYTHONUTF8=1"',
    `"${at(paths.hermesBin)}" %*`,
    'exit /b %ERRORLEVEL%',
    ''
  ].join('\r\n')
}

/** Puts the door in place. A failure is logged and the server goes on: the window of this machine
 *  and the routines do not depend on it. */
export function openServerDoor(
  paths: DoorPaths,
  home = process.env.AEC_SERVER_DOOR_HOME || homedir()
): boolean {
  const dir = join(home, SERVER_DOOR_DIR)
  const file = join(dir, SERVER_DOOR_FILE)
  const script = doorScript(paths, process.env)
  try {
    let before: string | null = null
    try {
      before = readFileSync(file, 'utf-8')
    } catch {
      before = null
    }
    if (before !== script) {
      mkdirSync(dir, { recursive: true })
      writeFileSync(file, script, 'utf-8')
    }
    console.log('aecpilot: server door ready for clients over ssh')
    return true
  } catch (error: unknown) {
    console.error('aecpilot: server door FAIL — clients cannot connect over ssh', error)
    return false
  }
}

/** Takes the door away once this installation is no server any more (stage 6 review): a client
 *  would go on reaching the core of a program that answers for its own window. Another
 *  installation's door stays.
 *
 *  Recognised by the installation folder, not by the core's path: an «app only» installation has
 *  no core, and its path to one is a different one (T134, 2026-12-18). */
export function closeServerDoor(
  installFolder: string,
  home = process.env.AEC_SERVER_DOOR_HOME || homedir()
): void {
  const file = join(home, SERVER_DOOR_DIR, SERVER_DOOR_FILE)
  const ours = `"${batchPath(join(resolve(installFolder), 'runtime'), process.env)}\\`.toLowerCase()
  try {
    const runsOurs = readFileSync(file, 'utf-8')
      .split(/\r?\n/)
      .some((line) => line.toLowerCase().startsWith(ours) && line.endsWith('" %*'))
    if (!runsOurs) return
    rmSync(file)
    console.log('aecpilot: no server here any more, the door for SSH clients is closed')
  } catch {
    // No door.
  }
}
