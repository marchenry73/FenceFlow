// a768: the office's Messages tab came back only with a page reload.
//
// crew-chat.mjs asked the server for the chat list ONCE, at sign-in. Any
// failure of that one read (the line dropping for a second, a timeout, a
// laptop waking up) was taken for "this server has no chat": the tab stayed
// hidden for the whole session, with no word said, while the crew went on
// writing. Live since 12 Dec (inventory 27 Dec, "new, small").
//
// Now only "no such function" (PGRST202 / 42883: a database without r90) is
// final. Any other failure is asked again, later each time, until it answers
// or the person signs out. A fake page and a fake server; no network.
import test from "node:test";
import assert from "node:assert/strict";
import { createCrewChat, chatRetryMs } from "../website/js/lib/crew-chat.mjs";

const wait = (ms = 30) => new Promise((r) => setTimeout(r, ms));
/** Until it is so, or three seconds: a loaded machine runs a 5 ms timer late. */
async function until(so) {
  for (let i = 0; i < 300 && !so(); i++) await wait(10);
}

function page(t, { answers }) {
  const els = {};
  const $ = (id) => (els[id] ??= {
    style: {}, value: "", textContent: "", innerHTML: "", on: {}, scrollHeight: 0, scrollTop: 0, clientHeight: 0,
    addEventListener(k, f) { this.on[k] = f; }, setAttribute() {}, focus() {}, selectionStart: 0, setSelectionRange() {}, checked: [],
    querySelectorAll(q) { return q?.startsWith("[data-") ? [] : this.checked; }, close() {}, showModal() {},
  });
  globalThis.document = { hidden: false, addEventListener() {} };
  const asked = [], shown = [];
  let channels = 0;
  const db = {
    async rpc(name) {
      if (name !== "crew_chat_list") return { data: [] };
      asked.push(name);
      const next = answers.length > 1 ? answers.shift() : answers[0];
      if (next === "throw") throw new TypeError("Failed to fetch");
      return next;
    },
    from: () => { const q = { select: () => q, eq: () => q, is: () => q, lt: () => q, gte: () => q, order: () => q, limit: async () => ({ data: [] }) }; return q; },
    channel: () => { channels++; const c = { on: () => c, subscribe: () => c }; return c; }, removeChannel() {},
  };
  const chat = createCrewChat({ db, $, tr: (k) => k, me: () => "olive", company: () => "co", jobs: () => [],
    esc: (s) => String(s || ""), dateLocale: () => "en-US", onAvailable: (v) => { shown.push(v); }, retryIn: () => 5 });
  t.after(() => chat.stop());
  return { chat, $, asked, shown, channels: () => channels };
}

const LIST = { data: [{ job_sync_id: null, unread: 3 }] };
const DOWN = { error: { message: "TypeError: Failed to fetch" } };

test("a first read that fails for the line's sake is asked again, and the tab appears when it answers", async (t) => {
  const p = page(t, { answers: [DOWN, DOWN, LIST] });
  assert.equal(await p.chat.start(), false, "not there yet");
  assert.equal(p.shown.at(-1), false);
  await until(() => p.shown.at(-1) === true);
  assert.equal(p.shown.at(-1), true, "the tab stayed hidden for the session after one failed read");
  assert.equal(p.asked.length, 3);
  assert.equal(p.$("chatUnread").textContent, "3");
  assert.equal(p.channels(), 1, "the live feed is joined once, when the chat is there");
  await wait();
  assert.equal(p.asked.length, 3, "and it stops asking once it has its answer");
});

test("a read that throws, or answers something that is no list, is asked again too", async (t) => {
  const p = page(t, { answers: ["throw", { data: null }, LIST] });
  assert.equal(await p.chat.start(), false);
  await until(() => p.shown.at(-1) === true);
  assert.deepEqual([p.shown.at(-1), p.asked.length], [true, 3]);
});

test("a server that has no chat (no such function), or refuses this login, is asked once and never again", async (t) => {
  for (const code of ["PGRST202", "42883", "42501"]) {
    const p = page(t, { answers: [{ error: { code, message: "Could not find the function" } }] });
    assert.equal(await p.chat.start(), false);
    await wait();
    assert.deepEqual([p.shown.at(-1), p.asked.length, p.channels()], [false, 1, 0], code);
  }
});

test("signing out while it waits ends the asking; the next person's page starts clean", async (t) => {
  const p = page(t, { answers: [DOWN] });
  await p.chat.start();
  p.chat.stop();
  const then = p.asked.length;
  await wait();
  assert.equal(p.asked.length, then, "still asking for somebody who has signed out");
  assert.equal(p.shown.at(-1), false);
});

test("starting twice leaves one line of asking, not two", async (t) => {
  const p = page(t, { answers: [DOWN, DOWN, DOWN, LIST] });
  await p.chat.start();
  await p.chat.start();
  await until(() => p.shown.at(-1) === true);
  await wait(60);
  assert.equal(p.shown.at(-1), true);
  assert.equal(p.asked.length, 4, "a second start left the first one's retry running beside its own");
  assert.equal(p.channels(), 1);
});

test("it asks later each time and never less often than every five minutes", () => {
  assert.deepEqual([0, 1, 2, 3, 4, 5, 50].map(chatRetryMs), [20000, 40000, 80000, 160000, 300000, 300000, 300000]);
});
