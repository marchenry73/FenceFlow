// A LOST REPLY WHILE A LETTER IS BEING WRITTEN.
//
// 1. "Send later" put the time on the row and its reply was lost. The window
//    said it had failed and forgot the row had a time, so the next autosave
//    wrote half a sentence into a letter that was still going out.
// 2. A new draft's first save landed without its reply. The next autosave made
//    a second draft, and the first stayed in Drafts after the letter was sent,
//    offering to be sent again.
//
// Runs the page's own code against a made-up mail_drafts table. No network.
//   node --test tests/a617-a-lost-reply-on-a-letter-being-written.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { load, loadTL } from "./a27-pricelist-lib.mjs";

function composer({ thrown = false } = {}) {
  const els = {}, said = [], table = [];
  const fields = { mc_to: "jane@example.org", mc_subject: "Your fence", mc_body: "Hello Jane", mc_from: "fenceflow", mc_when: "2099-01-05T08:00" };
  const $ = (id) => (els[id] ??= { value: fields[id] ?? "" });
  // lose: the write lands, the answer does not. drop: the write never arrives.
  const net = { lose: null, drop: false };
  const from = () => {
    let op = "select", payload, one = false;
    const tests = [];
    const gone = () => { if (thrown) throw new TypeError("Failed to fetch"); return { data: null, error: { message: "Failed to fetch", code: "" } }; };
    const run = async () => {
      if (net.drop && op !== "select") { net.drop = false; return gone(); }
      let hit;
      if (op === "insert") {
        if (table.some((r) => r.id === payload.id)) return { data: null, error: { code: "23505", message: 'duplicate key value violates unique constraint "mail_drafts_pkey"' } };
        hit = [{ id: "srv-" + (table.length + 1), ...payload }];
        table.push(hit[0]);
      } else {
        hit = table.filter((r) => tests.every((t) => t(r)));
        if (op === "update") hit.forEach((r) => Object.assign(r, payload));
        if (op === "delete") hit.forEach((r) => table.splice(table.indexOf(r), 1));
      }
      if (net.lose && net.lose(op, payload)) { net.lose = null; return gone(); }
      return { data: one ? hit[0] ?? null : hit, error: null };
    };
    const set = (name) => (p) => { op = name; payload = p; return q; };
    const q = { select: () => q, eq: (k, v) => { tests.push((r) => r[k] === v); return q; }, is: (k, v) => { tests.push((r) => (r[k] ?? null) === v); return q; },
      insert: set("insert"), update: set("update"), delete: set("delete"),
      maybeSingle: () => { one = true; return run(); }, then: (ok, no) => run().then(ok, no) };
    return q;
  };
  const p = load(["scheduleCompose", "saveComposeDraft", "composeEarlierWent", "deleteMailDraft", "dropComposeDraft", "composeSnapshot", "composeDirty"], {
    $, tr: (k) => k, db: { from }, msg: (_b, text, kind) => said.push([text, kind]), plainError: (m) => m, cleanLine: String,
    parseAddressList: (s) => ({ ok: s ? [s] : [], bad: [] }), profile: { company_id: "C", id: "U" }, dateLocale: () => "en-US",
    closeCompose() {}, refreshFailedMail() {}, loadMailPeople() {}, loadMailThreads() {},
  }, `let mailDraftTimer = null;
      let mailCompose = { clientSendId: "S1", replyTo: null, forwardOf: null, files: [], busy: false, done: false, draftId: null, draftSaving: false };`,
  { c: "() => mailCompose" });
  p.c().initial = p.composeSnapshot();
  return { ...p, $, table, net, said };
}

for (const thrown of [false, true]) {
  const how = thrown ? " (thrown)" : "";

  test("Send later landed without its reply: the next change takes the time off" + how, async () => {
    const w = composer({ thrown });
    w.net.lose = (op, p) => op === "update" && !!p.send_at;
    await w.scheduleCompose();
    assert.ok(w.table[0].send_at, "control: the time is on the row");
    assert.deepEqual(w.said.at(-1), ["mailLaterNoAnswer", "err"]);
    assert.ok(!w.c().done && !w.c().scheduling);
    w.$("mc_body").value = "Hello Jane, we will not";
    await w.saveComposeDraft();
    assert.equal(w.table[0].body, "Hello Jane, we will not");
    assert.equal(w.table[0].send_at, null, "half a sentence has no time on it");
  });

  test("and pressing Send later again is one letter, with a time" + how, async () => {
    const w = composer({ thrown });
    w.net.lose = (op, p) => op === "update" && !!p.send_at;
    await w.scheduleCompose();
    await w.scheduleCompose();
    assert.equal(w.table.length, 1);
    assert.ok(w.table[0].send_at);
    assert.equal(w.table[0].client_send_id, "S1");
    assert.ok(w.c().done);
  });

  test("a new draft whose first reply was lost is one draft, with the last words" + how, async () => {
    const w = composer({ thrown });
    w.net.lose = (op) => op === "insert";
    w.$("mc_body").value = "one";
    assert.equal(await w.saveComposeDraft(), false);
    w.$("mc_body").value = "one two";
    assert.equal(await w.saveComposeDraft(), true);
    assert.deepEqual(w.table.map((r) => r.body), ["one two"]);
    assert.equal(w.c().draftId, w.table[0].id);
  });

  test("sent or thrown away before it was saved again, it does not stay in Drafts" + how, async () => {
    const w = composer({ thrown });
    w.net.lose = (op) => op === "insert";
    w.$("mc_body").value = "one";
    await w.saveComposeDraft();
    assert.equal(w.table.length, 1, "control: it is there");
    await w.dropComposeDraft();
    assert.equal(w.table.length, 0);
  });

  test("a first save that never arrived is made by the next one" + how, async () => {
    const w = composer({ thrown });
    w.net.drop = true;
    w.$("mc_body").value = "one";
    assert.equal(await w.saveComposeDraft(), false);
    assert.equal(w.table.length, 0);
    assert.equal(await w.saveComposeDraft(), true);
    assert.equal(w.table.length, 1);
  });
}

test("the scheduled one left meanwhile: what was typed since is a draft of its own", async () => {
  const w = composer();
  w.net.lose = (op, p) => op === "update" && !!p.send_at;
  await w.scheduleCompose();
  const first = w.table[0];
  first.send_state = "sent";
  w.$("mc_body").value = "PS";
  await w.saveComposeDraft();
  assert.deepEqual(w.table.map((r) => r.body), ["Hello Jane", "PS"]);
  assert.notEqual(w.c().draftId, first.id);
  assert.notEqual(w.c().clientSendId, "S1");
});

test("the words are there in all three languages, and the table refuses a second row with one id", () => {
  const TL = loadTL();
  assert.equal(new Set(["en", "es", "fr"].map((l) => TL[l].mailLaterNoAnswer)).size, 3);
  assert.match(readFileSync("supabase_m2_mail_drafts_and_mailbox_access.sql", "utf8"),
    /create table if not exists public\.mail_drafts \(\s*id\s+uuid primary key/);
});
