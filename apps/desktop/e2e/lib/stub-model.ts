// Task T132: a model that costs nothing and does exactly what the test says. An OpenAI-compatible
// endpoint on 127.0.0.1 for a LIVE core: everything but the model itself is real — the agent
// loop, its tools, the gateway, the window. `plan` is the next tool calls; with an empty plan the
// stub answers with the last tool result. Side requests of the core (a chat's title, a summary)
// carry no tools and get a plain word.
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'

interface Message {
  role: string
  content?: unknown
}
interface Tool {
  function?: { name?: string; parameters?: { properties?: Record<string, unknown> } }
}

export interface StubModel {
  /** `model:` of config.yaml. */
  configYaml: string
  /** The calls the model makes next, one per answer. */
  plan: { name: string; arguments: Record<string, unknown> }[]
  /** The words of the next answers, one per answer without a call; empty — the last result. */
  answers: string[]
  /** Every tool result the model was given, in order. */
  results: string[]
  /** The person's message of every chat request, as the core expanded it (attachments inlined). */
  prompts: string[]
  /** Requests made beside the chat, without tools: titles, reviews, summaries. */
  asides: string[]
  /** Answers such a request; `undefined` leaves the usual «Готово.». */
  aside?: (request: string) => string | undefined
  /** The parameters of a tool in the last request of a chat; null — the tool was not offered. */
  offered(tool: string): string[] | null
  /** The provider cannot be reached, as when the network is gone; `online` brings it back. */
  offline(): Promise<void>
  online(): Promise<void>
  close(): Promise<void>
}

const text = (content: unknown): string =>
  typeof content === 'string' ? content : content == null ? '' : JSON.stringify(content)

/** `at` — a fixed port, when the profile outlives the run (the update check). */
export async function startStubModel(at = 0): Promise<StubModel> {
  let tools: Tool[] = []
  let calls = 0
  const stub: StubModel = {
    configYaml: '',
    plan: [],
    answers: [],
    results: [],
    prompts: [],
    asides: [],
    offered: (name) => {
      const tool = tools.find((one) => one.function?.name === name)
      return tool ? Object.keys(tool.function?.parameters?.properties ?? {}) : null
    },
    offline: () => stop(),
    online: () => new Promise((resolve) => server.listen(port, '127.0.0.1', resolve)),
    close: () => stop()
  }
  let port = 0
  const stop = (): Promise<void> =>
    new Promise((resolve) => {
      server.close(() => resolve())
      server.closeAllConnections()
    })

  const server = createServer((request, response) => {
    const json = (body: unknown): void => {
      response.writeHead(200, { 'content-type': 'application/json' })
      response.end(JSON.stringify(body))
    }
    if (request.method !== 'POST') {
      json({
        object: 'list',
        data: [{ id: 'stub-model', object: 'model', context_length: 200000 }]
      })
      return
    }
    const chunks: Buffer[] = []
    request.on('data', (chunk: Buffer) => chunks.push(chunk))
    request.on('end', () => {
      const body = JSON.parse(Buffer.concat(chunks).toString('utf-8')) as {
        messages?: Message[]
        stream?: boolean
        tools?: Tool[]
      }
      const last = body.messages?.at(-1)
      const inChat = Boolean(body.tools?.length)
      if (inChat) tools = body.tools!
      if (inChat && last?.role === 'tool') stub.results.push(text(last.content))
      if (inChat && last?.role === 'user') stub.prompts.push(text(last.content))

      const aside = inChat ? '' : (body.messages ?? []).map((m) => text(m.content)).join('\n')
      if (!inChat) stub.asides.push(aside)

      const planned = inChat ? stub.plan.shift() : undefined
      const message = planned
        ? {
            role: 'assistant',
            content: null,
            tool_calls: [
              {
                index: 0,
                id: `call_stub_${++calls}`,
                type: 'function',
                function: { name: planned.name, arguments: JSON.stringify(planned.arguments) }
              }
            ]
          }
        : {
            role: 'assistant',
            content:
              (inChat ? stub.answers.shift() : stub.aside?.(aside)) ??
              (last?.role === 'tool' ? `Итог: ${text(last.content).slice(0, 1500)}` : 'Готово.')
          }
      const finish = planned ? 'tool_calls' : 'stop'
      const usage = { prompt_tokens: 10, completion_tokens: 5, total_tokens: 15 }
      const head = { id: `stub-${Date.now()}`, created: 1, model: 'stub-model' }
      if (!body.stream) {
        json({
          ...head,
          object: 'chat.completion',
          choices: [{ index: 0, message, finish_reason: finish }],
          usage
        })
        return
      }
      response.writeHead(200, { 'content-type': 'text/event-stream' })
      const chunk = (choices: unknown[], more = {}): void => {
        response.write(
          `data: ${JSON.stringify({ ...head, object: 'chat.completion.chunk', choices, ...more })}\n\n`
        )
      }
      chunk([{ index: 0, delta: message, finish_reason: null }])
      chunk([{ index: 0, delta: {}, finish_reason: finish }])
      chunk([], { usage })
      response.end('data: [DONE]\n\n')
    })
  })
  await new Promise<void>((resolve) => server.listen(at, '127.0.0.1', resolve))
  port = (server.address() as AddressInfo).port
  stub.configYaml = [
    'model:',
    '  default: stub-model',
    '  provider: custom',
    `  base_url: http://127.0.0.1:${port}/v1`,
    '  api_key: stub',
    '  context_length: 200000'
  ].join('\n')
  return stub
}
