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

import { checks, sleep, startProbeCore, until } from "./probe-gateway.mjs";

const ANSWER = "Со вчера появилось два новых листа";
const REPLY = "Это КЖ-12 и КЖ-13";

const asked = [];
const { check, failures, finish } = checks();
const core = await startProbeCore({
  reply: (body) => {
    asked.push(body);
    return JSON.stringify(body.messages ?? "").includes("какие именно") ? REPLY : ANSWER;
  },
});
const { dial, rest } = core;

try {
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

  // The laptop of an AECPilot server (src/main/inbox-reply.ts): the word is given for one message.
  // The refusal left the run as it was, so the same item is answered.
  await plain.call("client.capabilities", { desktop_local: true });
  const fromLaptop = await reply(plain);
  await plain.call("client.capabilities", { desktop_local: false });
  check("a reply over SSH is admitted", !fromLaptop.error, fromLaptop);
  const answeredThere = await until("the answer on the laptop", async () =>
    JSON.stringify(plain.events).includes(REPLY) || null).catch(() => false);
  check("a reply over SSH is answered after the word is taken back", answeredThere, plain.events.slice(-5));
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
  await core.close(failures.length > 0);
}
finish();
