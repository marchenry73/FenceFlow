// ONE CREW INVITATION AT A TIME PER ADDRESS.
//
// "Resend invite" on the Team table POSTs to invite-crew, which mails the same
// team code every time and counts each send against the company's twenty an
// hour. There was no in-flight guard, so a double tap sent two identical
// letters and spent two of the twenty.
//
// This lifts the REAL sendCrewInvite / sendCrewInviteNow out of the office and
// runs them against a fetch-shaped stub the test answers by hand.
//
// Run:  node --test tests/a346-one-crew-invite-at-a-time.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const SRC = readFileSync("website/dashboard.html", "utf8");

const grabFn = (src, name) => {
  const start = src.indexOf("function " + name + "(");
  if (start < 0) throw new Error("not found: " + name);
  const head = src.lastIndexOf("async ", start) === start - 6 ? start - 6 : start;
  let i = src.indexOf("{", start), depth = 0;
  for (let j = i; j < src.length; j++) {
    if (src[j] === "{") depth++;
    else if (src[j] === "}") { depth--; if (!depth) return src.slice(head, j + 1); }
  }
  throw new Error("unbalanced: " + name);
};

function harness() {
  const calls = [];
  const notices = [];
  const env = {
    callInviteCrew: payload => new Promise(resolve => calls.push({ payload, resolve })),
    showCrewInviteNotice: (html, kind) => notices.push({ html, kind }),
    esc: s => String(s),
    tr: (k, a) => k + (a ? ":" + a : ""),
    $: () => null,
  };
  const names = Object.keys(env);
  const api = new Function(
    ...names,
    [
      "const crewInvitesOut = new Set();",
      grabFn(SRC, "sendCrewInvite"),
      grabFn(SRC, "sendCrewInviteNow"),
      "return { send: sendCrewInvite, out: crewInvitesOut };",
    ].join("\n"),
  )(...names.map(n => env[n]));
  const answer = (status, body) => calls.shift().resolve({ status, body });
  const tick = () => new Promise(r => setImmediate(r));
  return { api, calls, notices, answer, tick };
}

const ANA = { sync_id: "s1", name: "Ana", email: "ana@example.com", role: "Crew" };

test("a second tap while the first invitation is out sends nothing", async () => {
  const h = harness();
  const first = h.api.send(ANA);
  await h.tick();
  h.api.send(ANA);
  h.api.send({ ...ANA, email: "  ANA@Example.com " });   // same inbox, other spelling
  await h.tick();
  assert.equal(h.calls.length, 1, "one request, not three");
  h.answer(200, { sent: true });
  await first;
  assert.equal(h.notices.at(-1).kind, "ok");
});

test("the address can be invited again once the first answer is back", async () => {
  const h = harness();
  const first = h.api.send(ANA);
  await h.tick();
  h.answer(200, { sent: true });
  await first;
  assert.equal(h.api.out.size, 0);
  h.api.send(ANA);
  await h.tick();
  assert.equal(h.calls.length, 1, "a deliberate later resend still goes");
});

test("a failed or thrown request releases the address", async () => {
  const h = harness();
  const first = h.api.send(ANA);
  await h.tick();
  h.answer(500, { error: "nope" });
  await first;
  assert.equal(h.notices.at(-1).kind, "err");
  assert.equal(h.api.out.size, 0, "a 500 must not lock the button for the session");

  // A throw inside the send (bad body shape) still releases it.
  const second = h.api.send(ANA);
  await h.tick();
  h.calls.shift().resolve(null);
  await assert.rejects(second);
  assert.equal(h.api.out.size, 0, "finally, not only on the happy path");
});

test("a different address is not held up by one still out (Save after an email change)", async () => {
  const h = harness();
  h.api.send(ANA);
  await h.tick();
  h.api.send({ ...ANA, email: "ana.new@example.com" });
  await h.tick();
  assert.equal(h.calls.length, 2);
  assert.equal(h.calls[1].payload.email, "ana.new@example.com");
});

test("a row with no email sends nothing and holds nothing", async () => {
  const h = harness();
  await h.api.send({ ...ANA, email: "" });
  await h.api.send(null);
  assert.equal(h.calls.length, 0);
  assert.equal(h.api.out.size, 0);
});

test("the Resend invite button is faded while its invitation is out", () => {
  const i = SRC.indexOf("#empRows .resend-invite");
  assert.ok(i > 0);
  const handler = SRC.slice(i, i + 600);
  assert.match(handler, /b\.disabled = true;\s*sendCrewInvite\(emp\)\.finally\(\(\)=>\{ b\.disabled = false; \}\)/);
});
