// The `aec-workbench` MCP server in the main process (task T99, decision 0025, C11).
//
// The core reaches the project's tasks through this server: HTTP on 127.0.0.1 only,
// a port the OS picks at start, the token of this run of the program in every
// request (`mcp-auth.ts`). The core learns the port and the token from its
// environment (`AEC_TASKS_PORT`, `AEC_TASKS_TOKEN`); config.yaml holds only the
// references (`runtime/register-aec-workbench.mjs`).
//
// Stateless Streamable HTTP: each POST gets its own MCP server object and transport,
// answered as JSON, so there is no session to leak or to lose on a reconnect.

import { createServer, type IncomingMessage, type Server as HttpServer } from 'node:http'
import type { AddressInfo } from 'node:net'

import { Server } from '@modelcontextprotocol/sdk/server/index.js'
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js'
import { CallToolRequestSchema, ListToolsRequestSchema } from '@modelcontextprotocol/sdk/types.js'

import { hasToken, isLoopbackHost, newToken, TOKEN_ENV } from './mcp-auth'
import { callWorkbenchTool, WORKBENCH_TOOLS, type ToolContext } from './workbench-tools'

export const PORT_ENV = 'AEC_TASKS_PORT'
export const SERVER_NAME = 'aec-workbench'
export const MCP_PATH = '/mcp'
/** A request body larger than this is refused: tool arguments are small. */
const MAX_BODY = 4 * 1024 * 1024

export interface WorkbenchMcp {
  port: number
  /** The address it listens on — 127.0.0.1, checked by the tests. */
  host: string
  token: string
  /** What the core's environment gets: the names its config.yaml refers to. */
  env: Record<string, string>
  close(): Promise<void>
}

function mcpServer(ctx: ToolContext): Server {
  const server = new Server(
    { name: SERVER_NAME, version: '1.0.0' },
    { capabilities: { tools: {} } }
  )
  server.setRequestHandler(ListToolsRequestSchema, () => ({ tools: WORKBENCH_TOOLS }))
  server.setRequestHandler(CallToolRequestSchema, async (request) =>
    callWorkbenchTool(request.params.name, request.params.arguments ?? {}, ctx)
  )
  return server
}

function readBody(req: IncomingMessage): Promise<unknown> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = []
    let size = 0
    req.on('data', (chunk: Buffer) => {
      size += chunk.length
      if (size > MAX_BODY) {
        reject(new Error('body too large'))
        req.destroy()
        return
      }
      chunks.push(chunk)
    })
    req.on('end', () => {
      try {
        const text = Buffer.concat(chunks).toString('utf8')
        resolve(text ? (JSON.parse(text) as unknown) : undefined)
      } catch (error) {
        reject(error)
      }
    })
    req.on('error', reject)
  })
}

/** Starts the server on 127.0.0.1 with a fresh token. `port: 0` lets the OS pick. */
export function startWorkbenchMcp(
  ctx: ToolContext,
  options: { port?: number; token?: string } = {}
): Promise<WorkbenchMcp> {
  const token = options.token ?? newToken()
  let port = 0
  const http: HttpServer = createServer((req, res) => {
    const deny = (status: number, message: string): void => {
      res.writeHead(status, { 'content-type': 'text/plain; charset=utf-8' }).end(message)
    }
    // Order matters: a request from a rebound page or another program learns nothing
    // beyond «no» — not even whether the path exists.
    if (!isLoopbackHost(req.headers.host, port)) return deny(403, 'forbidden host')
    if (!hasToken(req.headers.authorization, token)) return deny(401, 'unauthorized')
    if ((req.url ?? '').split('?')[0] !== MCP_PATH) return deny(404, 'not found')
    if (req.method !== 'POST') return deny(405, 'method not allowed')
    void (async () => {
      const server = mcpServer(ctx)
      const transport = new StreamableHTTPServerTransport({
        sessionIdGenerator: undefined,
        enableJsonResponse: true
      })
      res.on('close', () => {
        void transport.close()
        void server.close()
      })
      try {
        const body = await readBody(req)
        await server.connect(transport)
        await transport.handleRequest(req, res, body)
      } catch (error) {
        console.warn('[workbench] MCP request failed:', error)
        if (!res.headersSent) deny(400, 'bad request')
        else res.end()
      }
    })()
  })
  return new Promise((resolve, reject) => {
    http.once('error', reject)
    http.listen(options.port ?? 0, '127.0.0.1', () => {
      http.off('error', reject)
      const address = http.address() as AddressInfo
      port = address.port
      resolve({
        port,
        host: address.address,
        token,
        env: { [PORT_ENV]: String(port), [TOKEN_ENV]: token },
        close: () =>
          new Promise<void>((done) => {
            http.closeAllConnections()
            http.close(() => done())
          })
      })
    })
  })
}
