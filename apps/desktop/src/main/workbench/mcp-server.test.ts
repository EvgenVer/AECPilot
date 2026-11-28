// The `aec-workbench` MCP server (task T99): only 127.0.0.1, only with the token of
// this run, and a real MCP client sees and calls the tools. Tasks on a temporary folder.

import { mkdtempSync, rmSync } from 'node:fs'
import { request as httpRequest } from 'node:http'
import { tmpdir } from 'node:os'
import path from 'node:path'

import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import { MCP_PATH, PORT_ENV, startWorkbenchMcp, type WorkbenchMcp } from './mcp-server'
import { TOKEN_ENV } from './mcp-auth'
import { TaskService } from './task-service'
import { WORKBENCH_TOOLS } from './workbench-tools'

let vault: string
let service: TaskService
let mcp: WorkbenchMcp

beforeEach(async () => {
  vault = mkdtempSync(path.join(tmpdir(), 'aec-mcp-'))
  service = await TaskService.open({
    vaultPath: vault,
    labels: { untitled: 'Без названия', newTask: 'Новая задача', statuses: { todo: 'К работе' } },
    today: () => '2026-11-28'
  })
  mcp = await startWorkbenchMcp({
    service: () => service,
    request: () => ({ id: 'req-1', text: 'заведи задачу' }),
    confirm: async () => false
  })
})

afterEach(async () => {
  await mcp.close()
  await service.close()
  rmSync(vault, { recursive: true, force: true })
})

function raw(headers: Record<string, string>, method = 'POST'): Promise<number> {
  return new Promise((resolve, reject) => {
    const req = httpRequest(
      { host: '127.0.0.1', port: mcp.port, path: MCP_PATH, method, headers },
      (res) => {
        res.resume()
        resolve(res.statusCode ?? 0)
      }
    )
    req.on('error', reject)
    req.end('{}')
  })
}

describe('aec-workbench MCP server', () => {
  it('hands the core its port and token by the names config.yaml refers to', () => {
    expect(mcp.env).toEqual({ [PORT_ENV]: String(mcp.port), [TOKEN_ENV]: mcp.token })
    expect(mcp.token).toMatch(/^[0-9a-f]{64}$/)
  })

  it('answers 401 without the token or with another one', async () => {
    expect(await raw({ 'content-type': 'application/json' })).toBe(401)
    expect(await raw({ authorization: `Bearer ${'0'.repeat(64)}` })).toBe(401)
    expect(await raw({ authorization: mcp.token })).toBe(401)
  })

  it('answers 403 to a Host that is not the loopback address (DNS rebinding)', async () => {
    expect(
      await raw({ host: `evil.example:${mcp.port}`, authorization: `Bearer ${mcp.token}` })
    ).toBe(403)
  })

  it('listens on 127.0.0.1 only', async () => {
    expect(mcp.host).toBe('127.0.0.1')
    // And so the IPv6 loopback, another address of this machine, does not reach it.
    const viaOther = await new Promise<string>((resolve) => {
      const req = httpRequest({ host: '::1', port: mcp.port, path: MCP_PATH, method: 'POST' })
      req.on('response', () => resolve('answered'))
      req.on('error', (error: NodeJS.ErrnoException) => resolve(error.code ?? 'error'))
      req.end()
    })
    expect(viaOther).not.toBe('answered')
  })

  it('a real MCP client with the token lists the tools and creates a task', async () => {
    const client = new Client({ name: 'test', version: '1.0.0' })
    const transport = new StreamableHTTPClientTransport(
      new URL(`http://127.0.0.1:${mcp.port}${MCP_PATH}`),
      { requestInit: { headers: { Authorization: `Bearer ${mcp.token}` } } }
    )
    await client.connect(transport)
    try {
      const { tools } = await client.listTools()
      expect(tools.map((tool) => tool.name)).toEqual(WORKBENCH_TOOLS.map((tool) => tool.name))
      expect(tools.length).toBeLessThanOrEqual(20)

      const created = await client.callTool({
        name: 'task_create',
        arguments: { title: 'Проверить узел У-5', due: '2026-12-05' }
      })
      expect(created.isError).toBeFalsy()
      expect(service.list().map((task) => task.title)).toEqual(['Проверить узел У-5'])
    } finally {
      await client.close()
    }
  })
})
