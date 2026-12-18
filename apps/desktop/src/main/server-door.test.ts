// Task T131 (decision 0030): the command file clients call over SSH.
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { afterEach, describe, expect, it } from 'vitest'

import { batchPath, closeServerDoor, doorScript, openServerDoor } from './server-door'

const ENV = {
  USERPROFILE: 'C:\\Users\\Евгений',
  APPDATA: 'C:\\Users\\Евгений\\AppData\\Roaming',
  LOCALAPPDATA: 'C:\\Users\\Евгений\\AppData\\Local'
}
const PATHS = {
  hermesBin: 'C:\\Users\\Евгений\\AppData\\Local\\Programs\\AECPilot\\runtime\\hermes.exe',
  hermesHome: 'D:\\Данные 100%\\hermes',
  lockDir: 'D:\\Данные 100%\\hermes\\gateway-locks'
}

const dirs: string[] = []
afterEach(() => dirs.splice(0).forEach((dir) => rmSync(dir, { recursive: true, force: true })))

describe('the server door', () => {
  it('names folders by their Windows variable, so a non-Latin user name is not in the file', () => {
    expect(batchPath(PATHS.hermesBin, ENV)).toBe(
      '%LOCALAPPDATA%\\Programs\\AECPilot\\runtime\\hermes.exe'
    )
    expect(batchPath('C:\\Users\\Евгений2\\x', ENV)).toBe('C:\\Users\\Евгений2\\x')
  })

  it('a percent sign of a path is not read as a variable', () => {
    expect(doorScript(PATHS, ENV)).toContain('set "HERMES_HOME=D:\\Данные 100%%\\hermes"')
  })

  it('passes the arguments and the exit code through', () => {
    const script = doorScript(PATHS, ENV)
    expect(script).toContain('hermes.exe" %*\r\nexit /b %ERRORLEVEL%')
    expect(script.replace(/\r\n/g, '')).not.toContain('\n')
  })

  it('is written into the home folder and follows a moved installation', () => {
    const home = mkdtempSync(join(tmpdir(), 'aec-door-'))
    dirs.push(home)
    const read = (): string => readFileSync(join(home, '.aecpilot', 'core.cmd'), 'utf-8')
    expect(openServerDoor(PATHS, home)).toBe(true)
    expect(read()).toContain('hermes.exe')
    expect(openServerDoor({ ...PATHS, hermesBin: 'E:\\new\\hermes.exe' }, home)).toBe(true)
    expect(read()).toContain('"E:\\new\\hermes.exe" %*')
  })

  it('goes away with the server mode, another installation keeps its own', () => {
    const home = mkdtempSync(join(tmpdir(), 'aec-door-'))
    dirs.push(home)
    const door = join(home, '.aecpilot', 'core.cmd')
    openServerDoor(PATHS, home)
    closeServerDoor('E:\\other', home)
    expect(existsSync(door)).toBe(true)
    // A folder whose name only begins like ours is another installation.
    closeServerDoor('C:\\Users\\Евгений\\AppData\\Local\\Programs\\AEC', home)
    expect(existsSync(door)).toBe(true)
    // «App only»: the core is gone and the folder is all that is left to recognise (T134).
    closeServerDoor('C:\\Users\\Евгений\\AppData\\Local\\Programs\\aecpilot\\', home)
    expect(existsSync(door)).toBe(false)
    closeServerDoor('C:\\Users\\Евгений\\AppData\\Local\\Programs\\AECPilot', home)
  })
})
