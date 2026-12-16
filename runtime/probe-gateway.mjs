// What a probe needs to talk to the REAL core without a paid model (tasks T126, T131): a stub
// model on the loopback, a fresh profile in the temp folder, the gateway's one-use tickets, REST
// and the socket. Nothing here reads or writes a profile of the owner or of the test suite.

import { execFileSync } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";

const TICKET = `
import json, sys
from contextlib import redirect_stdout
from pathlib import Path
from types import SimpleNamespace
with redirect_stdout(sys.stderr):
    from hermes_cli.gateway_client import _session_ticket
    endpoint = SimpleNamespace(**{'control_home': None, **json.loads(sys.argv[1])})
    ticket = _session_ticket(Path(endpoint.profile_id), endpoint, purpose=sys.argv[2],
                             scope='host' if sys.argv[2] == 'interactive' else None)
print(json.dumps(ticket))
`;

export const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

export async function until(what, read, ms = 90_000) {
  const deadline = Date.now() + ms;
  while (Date.now() < deadline) {
    const value = await read();
    if (value) return value;
    await sleep(300);
  }
  throw new Error(`timed out: ${what}`);
}

/**
 * An OpenAI-compatible endpoint. `reply(body)` says what the model answers: a string, an array of
 * strings (streamed with a pause of `pauseMs` between them) or `{name, arguments}` — a tool call.
 */
async function startStubModel(reply, pauseMs) {
  let calls = 0;
  const server = http.createServer((req, res) => {
    let raw = "";
    req.on("data", (chunk) => (raw += chunk));
    req.on("end", async () => {
      if (req.method === "GET") {
        res.writeHead(200, { "content-type": "application/json" });
        res.end(JSON.stringify({ object: "list", data: [{ id: "stub-model", object: "model" }] }));
        return;
      }
      const body = raw ? JSON.parse(raw) : {};
      const said = reply(body);
      const call = typeof said === "object" && !Array.isArray(said) ? said : null;
      const parts = call ? [] : [said].flat();
      const tool_calls = call && [{
        index: 0, id: `call_stub_${++calls}`, type: "function",
        function: { name: call.name, arguments: JSON.stringify(call.arguments) },
      }];
      const finish = call ? "tool_calls" : "stop";
      const base = { id: "stub", created: 1, model: "stub-model" };
      const usage = { prompt_tokens: 10, completion_tokens: 5, total_tokens: 15 };
      if (!body.stream) {
        const message = { role: "assistant", content: parts.join("") || null, ...(call ? { tool_calls } : {}) };
        res.writeHead(200, { "content-type": "application/json" });
        res.end(JSON.stringify({
          ...base, object: "chat.completion", usage, choices: [{ index: 0, finish_reason: finish, message }],
        }));
        return;
      }
      res.writeHead(200, { "content-type": "text/event-stream" });
      const chunk = (delta, end = null, extra = {}) =>
        res.write(`data: ${JSON.stringify({
          ...base, object: "chat.completion.chunk", choices: [{ index: 0, delta, finish_reason: end }], ...extra,
        })}\n\n`);
      if (call) chunk({ role: "assistant", content: null, tool_calls });
      for (const [index, part] of parts.entries()) {
        if (index > 0) await sleep(pauseMs);
        chunk({ role: "assistant", content: part });
      }
      chunk({}, finish, { usage });
      res.end("data: [DONE]\n\n");
    });
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  return server;
}

/**
 * The core's gateway on a fresh profile. Call it BEFORE importing anything that reads
 * `AEC_HERMES_HOME`. Returns `{home, rest, dial, close}`; `close(keep)` stops the gateway and
 * removes the profile unless asked to keep it for reading.
 */
export async function startProbeCore({ reply, pauseMs = 150, configYaml = "" }) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), "aec-probe-"));
  process.env.AEC_HERMES_HOME = home;
  const { ensureGateway, stopGateway, ticketRuntime } = await import("./serve.mjs");
  const stub = await startStubModel(reply, pauseMs);
  fs.writeFileSync(path.join(home, "config.yaml"), `model:
  default: stub-model
  provider: custom
  base_url: http://127.0.0.1:${stub.address().port}/v1
  api_key: stub
  context_length: 200000
nous:
  guest: false
onboarding:
  run: false
security:
  allow_lazy_installs: false
${configYaml}`);

  const close = async (keep = false) => {
    await stopGateway();
    stub.close();
    stub.closeAllConnections();
    if (keep) console.log(`profile kept: ${home}`);
    else fs.rmSync(home, { recursive: true, force: true, maxRetries: 5, retryDelay: 1000 });
  };
  const ensured = await ensureGateway();
  if (ensured.code !== 0) {
    await close();
    throw new Error(`gateway ensure: ${ensured.code} ${ensured.stderr.slice(-800)}`);
  }
  const answer = JSON.parse(ensured.stdout);
  const endpoint = answer.endpoint ?? answer;

  const ticket = (purpose) => {
    const { command, args, cwd, env } = ticketRuntime();
    const { profile_id, instance_id, runtime_protocol, control_home } = endpoint;
    const out = execFileSync(
      command,
      [...args, "-c", TICKET, JSON.stringify({ profile_id, instance_id, runtime_protocol, control_home }), purpose],
      { cwd, env, encoding: "utf8", windowsHide: true, stdio: ["ignore", "pipe", "inherit"] },
    );
    return JSON.parse(out);
  };

  const rest = async (method, route, body) => {
    const response = await fetch(`${endpoint.api_origin}${route}?profile=default`, {
      method,
      headers: { "x-hermes-gateway-ticket": ticket("native-http"), "content-type": "application/json" },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
    const text = await response.text();
    if (!response.ok) throw new Error(`${method} ${route}: HTTP ${response.status} ${text.slice(0, 300)}`);
    return text ? JSON.parse(text) : null;
  };

  /** One socket, introduced with `capabilities`. `events` — every frame that answers no request. */
  const dial = async (capabilities = { server_requests: true }) => {
    const ws = new WebSocket(`${endpoint.api_origin.replace(/^http/, "ws")}/api/ws`, [
      "hermes-gateway-v1",
      `hermes-gateway-ticket.${ticket("interactive")}`,
    ]);
    const pending = new Map();
    const events = [];
    let seq = 0;
    await new Promise((resolve, reject) => {
      ws.addEventListener("open", resolve);
      ws.addEventListener("close", (e) => reject(new Error(`socket closed: ${e.code} ${e.reason}`)));
    });
    ws.addEventListener("message", (event) => {
      const frame = JSON.parse(event.data);
      if (frame.id !== undefined && pending.has(frame.id)) {
        pending.get(frame.id)(frame);
        pending.delete(frame.id);
      } else events.push(frame);
    });
    const call = (method, params = {}) =>
      new Promise((resolve) => {
        const id = `p${++seq}`;
        pending.set(id, resolve);
        ws.send(JSON.stringify({ jsonrpc: "2.0", id, method, params }));
      });
    const respond = (id, result) => ws.send(JSON.stringify({ jsonrpc: "2.0", id, result }));
    await call("client.capabilities", capabilities);
    return { call, respond, events, close: () => ws.close() };
  };

  return { home, rest, dial, close };
}

export function checks() {
  const failures = [];
  return {
    failures,
    check(name, ok, seen) {
      console.log(`${ok ? "ok  " : "FAIL"} ${name}${ok ? "" : ` — ${JSON.stringify(seen)?.slice(0, 900)}`}`);
      if (!ok) failures.push(name);
    },
    finish() {
      console.log(failures.length ? `\nFAILED: ${failures.join("; ")}` : "\nall checks passed");
      process.exitCode = failures.length ? 1 : 0;
    },
  };
}
