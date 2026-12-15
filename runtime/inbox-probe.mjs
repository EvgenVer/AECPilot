// The Inbox end to end on the real core, without a paid model (task T126, UR69).
//
// What it proves:
//   1. a routine created over REST with `deliver: inbox` files its run into the Inbox, unread;
//      the same routine with `deliver: local` files nothing (so the app must ask for `inbox`);
//   2. a reply to the finished run is refused on a socket that did not declare itself the
//      local Desktop, and is answered on one that did (`client.capabilities {desktop_local}`):
//      the run becomes an ordinary chat;
//   3. mark-read clears the unread count.
//
// The model is a stub server on the loopback, the profile is a fresh temporary directory
// without any key — free by construction. Usage: node runtime/inbox-probe.mjs

import { execFileSync } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";

const HOME = fs.mkdtempSync(path.join(os.tmpdir(), "aec-inbox-probe-"));
process.env.AEC_HERMES_HOME = HOME;
const { ensureGateway, stopGateway, ticketRuntime } = await import("./serve.mjs");

const ANSWER = "Со вчера появилось два новых листа";
const REPLY = "Это КЖ-12 и КЖ-13";

// --- the stub model: an OpenAI-compatible endpoint that streams one fixed answer -------------

const asked = [];
const stub = http.createServer((req, res) => {
  let raw = "";
  req.on("data", (chunk) => (raw += chunk));
  req.on("end", () => {
    if (req.method === "GET") {
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify({ object: "list", data: [{ id: "stub-model", object: "model" }] }));
      return;
    }
    const body = raw ? JSON.parse(raw) : {};
    asked.push(body);
    const text = JSON.stringify(body.messages ?? "").includes("какие именно") ? REPLY : ANSWER;
    const base = { id: "stub", created: 1, model: "stub-model" };
    const usage = { prompt_tokens: 10, completion_tokens: 5, total_tokens: 15 };
    if (!body.stream) {
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify({
        ...base, object: "chat.completion", usage,
        choices: [{ index: 0, finish_reason: "stop", message: { role: "assistant", content: text } }],
      }));
      return;
    }
    res.writeHead(200, { "content-type": "text/event-stream" });
    const chunk = (delta, finish = null, extra = {}) =>
      res.write(`data: ${JSON.stringify({
        ...base, object: "chat.completion.chunk", choices: [{ index: 0, delta, finish_reason: finish }], ...extra,
      })}\n\n`);
    chunk({ role: "assistant", content: text });
    chunk({}, "stop", { usage });
    res.end("data: [DONE]\n\n");
  });
});
await new Promise((resolve) => stub.listen(0, "127.0.0.1", resolve));

fs.writeFileSync(path.join(HOME, "config.yaml"), `model:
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
`);

// --- the gateway: one-use tickets, REST and the socket ----------------------------------------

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

let endpoint;
function ticket(purpose) {
  const { command, args, cwd, env } = ticketRuntime();
  const { profile_id, instance_id, runtime_protocol, control_home } = endpoint;
  const out = execFileSync(
    command,
    [...args, "-c", TICKET, JSON.stringify({ profile_id, instance_id, runtime_protocol, control_home }), purpose],
    { cwd, env, encoding: "utf8", windowsHide: true, stdio: ["ignore", "pipe", "inherit"] },
  );
  return JSON.parse(out);
}

async function rest(method, route, body) {
  const response = await fetch(`${endpoint.api_origin}${route}?profile=default`, {
    method,
    headers: { "x-hermes-gateway-ticket": ticket("native-http"), "content-type": "application/json" },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  const text = await response.text();
  if (!response.ok) throw new Error(`${method} ${route}: HTTP ${response.status} ${text.slice(0, 300)}`);
  return text ? JSON.parse(text) : null;
}

async function dial(capabilities) {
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
  await call("client.capabilities", capabilities);
  return { call, events, close: () => ws.close() };
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
async function until(what, read, ms = 90_000) {
  const deadline = Date.now() + ms;
  while (Date.now() < deadline) {
    const value = await read();
    if (value) return value;
    await sleep(1000);
  }
  throw new Error(`timed out: ${what}`);
}

const failures = [];
function check(name, ok, seen) {
  console.log(`${ok ? "ok  " : "FAIL"} ${name}${ok ? "" : ` — ${JSON.stringify(seen)?.slice(0, 600)}`}`);
  if (!ok) failures.push(name);
}

try {
  const ensured = await ensureGateway();
  if (ensured.code !== 0) throw new Error(`gateway ensure: ${ensured.code} ${ensured.stderr.slice(-800)}`);
  endpoint = JSON.parse(ensured.stdout);
  endpoint = endpoint.endpoint ?? endpoint;

  const desktop = await dial({ server_requests: true, desktop_local: true });
  const list = async () => (await desktop.call("inbox.list")).result;

  const job = async (name, deliver) => {
    const made = await rest("POST", "/api/cron/jobs", {
      name, deliver, schedule: "0 5 1 1 *", prompt: "Что изменилось в папке проекта?",
    });
    await rest("POST", `/api/cron/jobs/${made.id}/trigger`);
    return made.id;
  };

  const silent = await job("Без входящих", "local");
  await until("the local run", async () => asked.length > 0 || null);
  await sleep(5000);
  check("a run delivered «local» is not in the Inbox", (await list())?.items.length === 0, await list());

  const filed = await job("Утренняя сводка", "inbox");
  const inbox = await until("the run in the Inbox", async () => {
    const now = await list();
    return now?.items.some((item) => !item.running) ? now : null;
  });
  const item = inbox.items[0];
  check("the run is in the Inbox, unread, with a preview",
    item.job_name === "Утренняя сводка" && item.unread && inbox.unread_count === 1 && item.preview.includes(ANSWER),
    inbox);

  const reply = async (client) => {
    const resumed = await client.call("session.resume", { session_id: item.session_id });
    if (resumed.error) return resumed;
    return client.call("prompt.submit", {
      session_id: resumed.result.session_id, text: "какие именно?", submission_id: crypto.randomUUID(),
    });
  };

  const plain = await dial({ server_requests: true });
  const refused = await reply(plain);
  // The message is admitted as a turn, and the turn fails with the read-only descriptor.
  const readOnly = await until("the read-only refusal", async () =>
    JSON.stringify(plain.events).includes("cron_session_read_only") || null, 30_000).catch(() => false);
  check("a reply from a client that is not the local Desktop is refused as read-only", readOnly, refused);
  plain.close();

  const accepted = await reply(desktop);
  check("a reply from the Desktop is admitted", !accepted.error, accepted);
  const done = await until("the answer to the reply", async () =>
    JSON.stringify(desktop.events).includes(REPLY) || null).catch(() => false);
  check("the reply is answered", done, desktop.events.slice(-5));

  await desktop.call("inbox.read", { session_id: item.session_id, read: true });
  const after = await list();
  check("read clears the count, the item stays", after.unread_count === 0 && after.items.length === 1, after);

  for (const id of [silent, filed]) await rest("DELETE", `/api/cron/jobs/${id}`);
  desktop.close();
} catch (error) {
  failures.push("probe");
  console.error(error);
} finally {
  await stopGateway();
  stub.close();
  stub.closeAllConnections();
  if (failures.length === 0) fs.rmSync(HOME, { recursive: true, force: true, maxRetries: 5, retryDelay: 1000 });
  else console.log(`profile kept: ${HOME}`);
}
console.log(failures.length ? `\nFAILED: ${failures.join("; ")}` : "\nall checks passed");
process.exitCode = failures.length ? 1 : 0;
