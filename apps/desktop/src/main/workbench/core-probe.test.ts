// Task T99, «проба ядра»: the core's own MCP client (Python, our pinned core) connects to
// the real `aec-workbench` server, sees the tools and creates a task. Free — no model —
// but it needs the core's venv and takes ~30 s, so it runs only on request:
//
//   AEC_WORKBENCH_PROBE=1 corepack pnpm -C apps/desktop exec vitest run --project node \
//     src/main/workbench/core-probe.test.ts
//
// Works on a temporary copy of runtime/e2e-profile, never on dev-profile.

import { spawn } from 'node:child_process'
import { cpSync, existsSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { pathToFileURL } from 'node:url'

import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import { startWorkbenchMcp, type WorkbenchMcp } from './mcp-server'
import { TaskService } from './task-service'

const RUNTIME = path.resolve(__dirname, '../../../../../runtime')
const enabled = process.env.AEC_WORKBENCH_PROBE === '1'

let home: string
let vault: string
let service: TaskService
let mcp: WorkbenchMcp

describe.runIf(enabled)('the core sees aec-workbench (probe)', () => {
  beforeAll(async () => {
    home = mkdtempSync(path.join(tmpdir(), 'aec-wb-probe-home-'))
    vault = mkdtempSync(path.join(tmpdir(), 'aec-wb-probe-vault-'))
    // Only what the core needs to start: config, SOUL, plugins.
    for (const name of ['config.yaml', 'SOUL.md', 'plugins', '.env']) {
      const from = path.join(RUNTIME, 'e2e-profile', name)
      if (existsSync(from)) cpSync(from, path.join(home, name), { recursive: true })
    }
    const register = (await import(
      /* @vite-ignore */ pathToFileURL(path.join(RUNTIME, 'register-aec-workbench.mjs')).href
    )) as { registerAecWorkbench: (o: { homeDir: string }) => { changed: boolean } }
    register.registerAecWorkbench({ homeDir: home })
    // The app's secret source and the `secrets:` section that turns it on, as the app
    // installs them — the multiplexed run below reads the port and token through them.
    const filter = (await import(
      /* @vite-ignore */ pathToFileURL(path.join(RUNTIME, 'register-secret-filter.mjs')).href
    )) as { installSecretFilter: (homeDir: string) => unknown }
    filter.installSecretFilter(home)
    service = await TaskService.open({
      vaultPath: vault,
      labels: { untitled: 'Без названия', newTask: 'Новая задача', statuses: { todo: 'К работе' } },
      today: () => '2026-11-28'
    })
    mcp = await startWorkbenchMcp({
      service: () => service,
      request: () => ({ id: 'probe', text: 'проба ядра' }),
      confirm: async () => false,
      canvas: {
        vaultPath: () => vault,
        helper: () => Promise.reject(new Error('no canvas window in the probe')),
        changed: () => undefined
      }
    })
  }, 60_000)

  afterAll(async () => {
    await mcp?.close()
    await service?.close()
    rmSync(home, { recursive: true, force: true })
    rmSync(vault, { recursive: true, force: true })
  })

  const probe = async (
    args: string[],
    extra: Record<string, string>
  ): Promise<{ code: number | null; out: string; err: string }> => {
    const env = (await import(
      /* @vite-ignore */ pathToFileURL(path.join(RUNTIME, 'hermes-env.mjs')).href
    )) as { PYTHON_BIN: string; PYTHON_ARGS: string[] }
    // The core runs while this process serves it, so spawn asynchronously.
    const output = await new Promise<{ code: number | null; out: string; err: string }>(
      (resolve) => {
        const child = spawn(
          env.PYTHON_BIN,
          [...env.PYTHON_ARGS, path.join(RUNTIME, 'workbench-core-probe.py'), ...args],
          {
            env: {
              ...process.env,
              ...mcp.env,
              ...extra,
              HERMES_HOME: home,
              PYTHONIOENCODING: 'utf-8'
            },
            windowsHide: true
          }
        )
        let out = ''
        let err = ''
        child.stdout.on('data', (chunk: Buffer) => (out += chunk.toString('utf8')))
        child.stderr.on('data', (chunk: Buffer) => (err += chunk.toString('utf8')))
        child.on('close', (code) => resolve({ code, out, err }))
      }
    )
    console.log(output.out)
    if (output.code !== 0) console.error(output.err.split('\n').slice(-30).join('\n'))
    return output
  }

  it('connects with the rendered references, lists the tools and creates a task', async () => {
    expect((await probe([], {})).code).toBe(0)
    expect(service.list().map((task) => task.title)).toContain('Проба ядра')
  }, 240_000)

  it('does the same under the profile multiplexer, from the profile secrets (review T99)', async () => {
    const names = Object.keys(mcp.env).sort().join(',')
    const output = await probe(['--multiplex'], { AEC_PROVIDER_KEY_NAMES: names })
    expect(output.code).toBe(0)
    expect(output.out).toContain('"multiplex_active": true')
    expect(output.out).toContain('"port_in_profile_secrets": true')
    // Control: without the list of names the port stays only in the process environment,
    // which the multiplexer does not read — the core cannot reach the server.
    const control = await probe(['--multiplex'], { AEC_PROVIDER_KEY_NAMES: '' })
    expect(control.code).not.toBe(0)
    expect(control.out).toContain('"port_in_profile_secrets": false')
  }, 240_000)
})
