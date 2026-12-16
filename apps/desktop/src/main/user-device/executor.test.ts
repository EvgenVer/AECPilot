// Commands on a real Git Bash child (task T132) — the donor's checks, on the platform we ship for.
import { existsSync, readdirSync } from 'node:fs'
import { join } from 'node:path'

import { describe, expect, it } from 'vitest'

import { deviceExecEnv } from './exec-env'
import { DEVICE_EXEC_CANCEL_EXIT, DEVICE_EXEC_TIMEOUT_EXIT, runDeviceExec } from './executor'

const tools = join(__dirname, '../../../../../runtime/core/tools')
const git = existsSync(tools)
  ? readdirSync(tools).find((name) => name.startsWith('git-'))
  : undefined
const shell = git ? join(tools, git, 'bin', 'bash.exe') : ''

describe.skipIf(process.platform !== 'win32' || !existsSync(shell))('a command in Git Bash', () => {
  const base = {
    env: deviceExecEnv(process.env, null),
    isWindows: true,
    login: false,
    shell,
    spawnCwd: process.cwd(),
    timeoutMs: 20_000
  }

  it('answers with everything it printed and its exit code', async () => {
    const outcome = await runDeviceExec({ ...base, command: 'echo out; echo err >&2; exit 3' }).done
    expect(outcome).toMatchObject({ exit_code: 3, truncated: false })
    expect(outcome.output).toContain('out\n')
    expect(outcome.output).toContain('err\n')
  })

  it('Cyrillic survives in the command, the folder and the input', async () => {
    const outcome = await runDeviceExec({
      ...base,
      command:
        'mkdir -p "Нормы СП" && cd "Нормы СП" && basename "$PWD"; cat; cd .. && rmdir "Нормы СП"',
      cwd: '/tmp',
      stdin: 'привет\nмир\n'
    }).done
    expect(outcome).toMatchObject({ exit_code: 0, output: 'Нормы СП\nпривет\nмир\n' })
  })

  it('a missing folder fails the command instead of running it elsewhere', async () => {
    const outcome = await runDeviceExec({ ...base, command: 'echo ran', cwd: '/no/such' }).done
    expect(outcome.exit_code).toBe(126)
    expect(outcome.output).not.toContain('ran')
  })

  it('a timeout ends the whole tree', async () => {
    const started = Date.now()
    const outcome = await runDeviceExec({
      ...base,
      command: '(sleep 8; echo leaked) & wait',
      timeoutMs: 1500
    }).done
    expect(outcome.exit_code).toBe(DEVICE_EXEC_TIMEOUT_EXIT)
    expect(Date.now() - started).toBeLessThan(7000)
    expect(outcome.output).not.toContain('leaked')
  })

  it('cancel ends it early', async () => {
    const running = runDeviceExec({ ...base, command: 'echo started; sleep 30' })
    await new Promise((resolve) => setTimeout(resolve, 1500))
    running.cancel()
    expect(await running.done).toMatchObject({ exit_code: DEVICE_EXEC_CANCEL_EXIT })
  })
})

describe('the environment of a command', () => {
  it('no keys, no settings of the program', () => {
    const env = deviceExecEnv(
      {
        AEC_HERMES_HOME: 'x',
        GEMINI_API_KEY: 'x',
        GITHUB_TOKEN: 'x',
        HERMES_HOME: 'x',
        NODE_OPTIONS: 'x',
        OPENAI_KEY_2: 'x',
        Path: 'C:\\bin',
        USERPROFILE: 'C:\\Users\\me'
      },
      'C:\\tools\\cua\\cua-driver.exe'
    )
    expect(env).toEqual({
      MSYS2_ARG_CONV_EXCL: '*',
      MSYS_NO_PATHCONV: '1',
      Path: process.platform === 'win32' ? 'C:\\tools\\cua;C:\\bin' : expect.any(String),
      USERPROFILE: 'C:\\Users\\me'
    })
  })
})
