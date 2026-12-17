// The chat over the gateway's own protocol, on the real core, without a paid model (task T131).
// Run it at every lift of the core's pin. It replaces four probes of the wire the core had before
// 1.0 (`own-chat`, `canonical-chat`, `server-requests`, `session-events`): what they measured of
// the chat itself is measured here on the wire the window speaks now.
//
//   1. a question of the model (`clarify`) reaches the window as a request with a string id; a
//      second window sees it too; the answer reaches the tool;
//   2. stopping the turn withdraws an open question, and a late answer breaks nothing;
//   3. a dangerous command waits for the person, and «deny» means it did not run;
//   4. a connection lost in the middle of an answer: the new one gets the running turn and its
//      whole text, nothing is lost or doubled.
//
// Usage: node runtime/chat-wire-probe.mjs

import { checks, startProbeCore, until } from "./probe-gateway.mjs";

const WORDS = Array.from({ length: 24 }, (_, index) => `слово${index + 1} `);
const plan = [];
const results = [];
const { check, failures, finish } = checks();

const core = await startProbeCore({
  pauseMs: 250,
  reply: (body) => {
    const last = body.messages?.at(-1);
    if (!body.tools?.length) return "Заголовок";
    if (last?.role === "tool") results.push(JSON.stringify(last.content));
    if (plan.length) return plan.shift();
    return JSON.stringify(last?.content ?? "").includes("длинно") ? WORDS : "Готово.";
  },
});

const requests = (client, method) =>
  client.events.filter((frame) => frame.method === method && typeof frame.id === "string");
/** Prompts the owner of the chat publishes as events and takes back over `<kind>.respond`. */
const prompts = (client, kind) =>
  client.events.filter((frame) => frame.params?.type === `${kind}.request`).map((frame) => frame.params);
const ended = (client, from) =>
  client.events.slice(from).find((frame) => frame.params?.type === "message.complete");

async function submit(client, session, text) {
  const answer = await client.call("prompt.submit", {
    session_id: session, text, submission_id: crypto.randomUUID(), clarify_batch: true,
  });
  if (answer.error) throw new Error(`prompt.submit: ${JSON.stringify(answer.error)}`);
}

try {
  const first = await core.dial();
  const made = await first.call("session.create", { source: "gui", request_id: crypto.randomUUID() });
  const session = made.result?.session_id;
  if (!session) throw new Error(`session.create: ${JSON.stringify(made)}`);

  // 1. A question, seen by two windows.
  plan.push({ name: "clarify", arguments: { questions: [{ question: "Какой файл открыть?", choices: ["a.txt", "b.txt"] }] } });
  await submit(first, session, "Спроси меня");
  const asked = await until("the question", async () => requests(first, "clarify")[0]);
  check("the question names its chat", asked.params.session_id === session, asked);
  const second = await core.dial();
  const seen = await second.call("session.resume", { session_id: session });
  const again = await until("the question in the second window", async () => requests(second, "clarify")[0], 15_000)
    .catch(() => null);
  check("a second window is told about the open question",
    Boolean(again) || JSON.stringify(seen.result?.open_requests ?? []).includes("Какой файл"), seen);
  second.close();
  let from = first.events.length;
  const question = asked.params.questions?.[0];
  if (question) {
    await first.call("clarify.lock", { request_id: asked.id, question_id: question.qid, answer: "b.txt" });
  } else first.respond(asked.id, { answer: "b.txt" });
  await until("the end of the turn", async () => ended(first, from));
  check("the answer reached the tool", results.at(-1)?.includes("b.txt"), results);

  // 2. A withdrawn question.
  plan.push({ name: "clarify", arguments: { questions: [{ question: "Чай или кофе?", choices: ["чай", "кофе"] }] } });
  await submit(first, session, "Спроси ещё раз");
  const open = await until("the second question", async () => requests(first, "clarify")[1]);
  from = first.events.length;
  // The turn to stop is named by its generation, so a late «stop» does not hit the next turn.
  const { execution_generation } = (await first.call("session.resume", { session_id: session })).result;
  const stopped = await first.call("session.interrupt", { session_id: session, execution_generation });
  check("the turn is stopped", !stopped.error, stopped);
  const withdrawn = await until("the withdrawal", async () =>
    first.events.slice(from).find((frame) => JSON.stringify(frame).includes("request.cancel")), 30_000).catch(() => null);
  check("the open question is withdrawn", JSON.stringify(withdrawn ?? "").includes(open.id), first.events.slice(from));
  await until("the end of the stopped turn", async () => ended(first, from), 30_000).catch(() => null);
  first.respond(open.id, { answer: "чай" });
  check("a late answer does not close the socket", !(await first.call("session.list", {})).error);

  // 3. A dangerous command. The program it names does not exist, so even a mistake stops nothing.
  const ghost = "aecpilot-probe-ghost";
  plan.push({ name: "terminal", arguments: { command: `taskkill /F /IM ${ghost}.exe` } });
  from = first.events.length;
  await submit(first, session, "Выполни команду");
  const approval = await until("the approval", async () => prompts(first, "approval")[0], 60_000).catch(() => null);
  check("a dangerous command waits for the person", JSON.stringify(approval ?? "").includes(ghost), first.events.slice(from));
  if (approval) {
    const { prompt_id, execution_generation } = { ...approval, ...approval.payload };
    const denied = await first.call("approval.respond", {
      session_id: session, prompt_id, execution_generation, choice: "deny",
    });
    check("the answer is accepted", !denied.error, denied);
  }
  await until("the end of the refused turn", async () => ended(first, from));
  check("«deny»: it did not run", /den(y|ied)|BLOCKED/i.test(results.at(-1) ?? ""), results.at(-1));

  // 4. A connection lost in the middle of an answer.
  from = first.events.length;
  await submit(first, session, "Ответь длинно");
  await until("a few pieces", async () =>
    first.events.slice(from).filter((frame) => frame.params?.type === "message.delta").length >= 3);
  first.close();
  const third = await core.dial();
  const resumed = await third.call("session.resume", { session_id: session });
  check("the new connection finds the turn running", resumed.result?.running === true, resumed);
  await until("the end of the answer", async () => ended(third, 0));
  const history = await third.call("session.resume", { session_id: session });
  const text = JSON.stringify(history.result?.messages?.at(-1) ?? "");
  check("the whole answer is in the chat, once",
    text.includes(`"${WORDS.join("").trim()}`) && text.split("слово12").length === 2, text);
  third.close();
} catch (error) {
  failures.push("probe");
  console.error(error);
} finally {
  await core.close(failures.length > 0);
}
finish();
