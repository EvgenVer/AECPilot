// «The agent's request» for the task journal (task T99, decision 0025, UR62).
//
// The core does not tell an MCP server which session or which prompt a tool call
// belongs to. The main process does know when a turn starts: every prompt the person
// sends goes through it (`gateway:rpc`, `startsTurn`). So a request is a turn the
// person started here, and a tool call belongs to the newest one.
//
// Ceilings, recorded in docs/components/workbench.md:
// - two turns running at once in two chats share the newer request, and its undo also
//   undoes the other's changes; a `/btw` or a prompt queued during a turn starts a new
//   request, so the running turn's later changes land in it;
// - work the core starts on its own after the first turn — a scheduled routine, a cron
//   job, a worker of the agents' board — is filed under the person's latest request.
//   Before any turn of this run, such work gets a request of its own.

import { randomUUID } from 'node:crypto'

import { startsTurn } from '../secret-filter-guard-pure'

export interface AgentRequest {
  id: string
  /** The start of the person's prompt, for the list of requests to undo. */
  text: string
  /** The project open when the turn started (review T107): the request's tool calls
   *  change that project only, even if the person opens another one meanwhile. */
  vault?: string | null
}

let projectNow: () => string | null = () => null

/** Where the main process says which project is open. */
export function trackAgentRequestProject(current: () => string | null): void {
  projectNow = current
}

const TEXT_LIMIT = 200
let current: AgentRequest | null = null

function promptText(params: unknown): string {
  const p = (params ?? {}) as Record<string, unknown>
  const raw = [p.text, p.prompt, p.arg, p.name].find((value) => typeof value === 'string')
  const text = typeof raw === 'string' ? raw.replace(/\s+/g, ' ').trim() : ''
  return text.length > TEXT_LIMIT ? `${text.slice(0, TEXT_LIMIT)}…` : text
}

/** Called for every RPC the window sends to the core; a turn start opens a request. */
export function noteAgentTurn(method: string, params: unknown): void {
  if (!startsTurn(method, params)) return
  current = { id: randomUUID(), text: promptText(params), vault: projectNow() }
}

/** The request a tool call belongs to. */
export function currentAgentRequest(): AgentRequest {
  current ??= { id: randomUUID(), text: '', vault: projectNow() }
  return current
}

export function resetAgentRequestsForTest(): void {
  current = null
}
