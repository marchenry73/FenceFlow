// "Send later" in the office. Runs the page's own code against a fake
// mail_drafts table.
//
//   node --test --import ./scripts/sandbox/register.mjs tests/a508-send-later-sends-what-is-on-screen.test.mjs
//
// THE DEFECTS. A letter the page had written, not yet edited, was "nothing to
// keep": Send later saved nothing, scheduled nothing and said nothing. When the
// save failed, or an autosave was still under way, the OLD row was given the
// time and the old text went out. A reply, an attachment or the company's own
// mailbox was accepted, then refused (or stripped) hours later by the sweep.
// And a letter the sweep had sent stayed in Drafts, offering to be sent again.
import { test } from "node:test";
import assert from "node:assert/strict";
import { load, grab } from "./a27-pricelist-lib.mjs";

const DICT = {};
for (const l of ["en", "es", "fr"]) DICT[l] = (await import(`../website/js/i18n/${l}.mjs`)).default;
const tr = (k, ...a) => { let i = 0; return String(DICT.en[k] ?? k).replace(/%s/g, () => a[i++]); };
const SENT_ID = "11111111-0000-4000-8000-000000000001";
const JOB = "22222222-0000-4000-8000-000000000002";

/** The composer, open on `draft` (or on a new letter). */
async function composer({ from = "fenceflow", rows = [], opts = {}, saveError = null, slow = 0 } = {}) {
  const els = {}, said = [], notes = [], opened = [];
  const fields = { mc_to: "jane@example.org", mc_cc: "", mc_bcc: "", mc_subject: "Your fence", mc_body: "Hello Jane", mc_from: from,
    mc_when: "2099-01-05T08:00" };
  const $ = (id) => (els[id] ??= { value: fields[id] ?? "", classList: { add() {}, remove() {} }, className: "", textContent: "" });
  const table = rows.map((r) => ({ ...r }));
  const writes = [];
  const from_ = () => {
    let op = "select", payload, tests = [], one = false;
    const run = async () => {
      if (op !== "select" && "subject" in payload && slow) await new Promise((r) => setTimeout(r, slow));
      if (saveError && op !== "select") return { data: null, error: { message: saveError } };
      if (op === "insert") { const row = { id: "d" + (table.length + 1), ...payload }; table.push(row); writes.push(payload); return { data: one ? row : [row], error: null }; }
      const hit = table.filter((r) => tests.every((t) => t(r)));
      if (op === "update") { hit.forEach((r) => Object.assign(r, payload)); writes.push(payload); }
      return { data: one ? hit[0] ?? null : hit, error: null };
    };
    const q = { select: () => q, eq: (k, v) => { tests.push((r) => r[k] === v); return q; },
      update: (p) => { op = "update"; payload = p; return q; }, insert: (p) => { op = "insert"; payload = p; return q; },
      maybeSingle: () => { one = true; return run(); }, then: (ok, no) => run().then(ok, no) };
    return q;
  };
  const p = load(["scheduleCompose", "saveComposeDraft", "composeSnapshot", "composeDirty", "openMailDraft"], {
    $, tr, db: { from: from_ }, msg: (_i, text, kind) => said.push([text, kind]), plainError: (m) => m, cleanLine: (s) => String(s),
    parseAddressList: (s) => { const all = String(s).split(",").map((x) => x.trim()).filter(Boolean);
      return { ok: all.filter((x) => x.includes("@")), bad: all.filter((x) => !x.includes("@")) }; },
    profile: { company_id: "C", id: "U" }, dateLocale: () => "en-US", closeCompose() {}, loadMailThreads: () => notes.push("reload"),
    mailSyncNote: (t) => notes.push(t), openCompose: async (o) => opened.push(o), opts,
  }, `let mailDraftTimer = null, mailThread = null;
      let mailCompose = { clientSendId: "${SENT_ID}", replyTo: null, forwardOf: null, files: [], jobSyncId: null, quoteSendFor: null,
        busy: false, done: false, draftId: null, draftSaving: false, ...opts };`,
  { c: "() => mailCompose" });
  p.c().initial = p.composeSnapshot();
  return { p, $, table, writes, said, notes, opened, last: () => said.at(-1) };
}

test("a letter nobody edited is scheduled, quote and all", async () => {
  const w = await composer({ opts: { jobSyncId: JOB, quoteSendFor: JOB } });
  await w.p.scheduleCompose();
  assert.equal(w.table.length, 1);
  const row = w.table[0];
  assert.deepEqual([row.to_text, row.body, row.client_send_id, row.quote_send_for, row.hide_cta_url, row.send_state],
    ["jane@example.org", "Hello Jane", SENT_ID, JOB, true, null]);
  assert.equal(row.send_at, new Date("2099-01-05T08:00").toISOString());
  assert.equal(w.last()[1], "ok");
  assert.ok(w.p.c().done);
});

test("an untouched window still leaves no draft behind", async () => {
  const w = await composer();
  assert.equal(await w.p.saveComposeDraft(), false);
  assert.deepEqual(w.table, []);
});

test("when the save fails the old text is not given a time", async () => {
  const w = await composer({ rows: [{ id: "d1", body: "OLD" }], opts: { draftId: "d1" }, saveError: "offline" });
  w.$("mc_body").value = "NEW";
  await w.p.scheduleCompose();
  assert.equal(w.table[0].send_at, undefined);
  assert.deepEqual(w.last(), ["offline", "err"]);
  assert.ok(!w.p.c().done && !w.p.c().scheduling, "the window stays open and can try again");
});

test("an autosave under way is waited for, and the last words typed are what goes", async () => {
  const w = await composer({ slow: 60 });
  w.$("mc_body").value = "first";
  const auto = w.p.saveComposeDraft();
  w.$("mc_body").value = "last words";
  const a = w.p.scheduleCompose(), b = w.p.scheduleCompose(); // and a double press
  await Promise.all([auto, a, b]);
  assert.equal(w.table.length, 1);
  assert.equal(w.table[0].body, "last words");
  assert.ok(w.table[0].send_at);
  assert.equal(w.writes.filter((x) => x.send_at).length, 1);
});

test("a draft deleted in another tab is not announced as scheduled", async () => {
  const w = await composer({ opts: { draftId: "gone" } });
  await w.p.scheduleCompose();
  assert.deepEqual(w.last(), [DICT.en.mailDraftGone, "err"]);
  assert.ok(!w.p.c().done);
});

test("what the server would refuse later is refused now, in every language", async () => {
  const cases = [["mailLaterNoReply", { opts: { replyTo: "m1" } }], ["mailLaterNoReply", { opts: { forwardOf: "m1" } }],
    ["mailLaterNoFiles", { opts: { files: [{}] } }], ["mailLaterFrom", { from: "33333333-0000-4000-8000-000000000003" }], ["mailLaterFrom", { from: "" }]];
  for (const [key, o] of cases) {
    const w = await composer(o);
    await w.p.scheduleCompose();
    assert.deepEqual([w.last(), w.table], [[DICT.en[key], "err"], []], key);
    assert.equal(new Set(["en", "es", "fr"].map((l) => DICT[l][key])).size, 3, key);
  }
  const cc = await composer();
  cc.$("mc_cc").value = "not an address";
  await cc.p.scheduleCompose();
  assert.deepEqual([cc.last()[1], cc.table], ["err", []]);
});

test("reopening a waiting quote keeps it that quote and keeps its send id; a failed one gets a new id", async () => {
  const row = { id: "d1", to_text: "a@b.c", job_sync_id: JOB, account_id: null, quote_send_for: JOB, client_send_id: SENT_ID, send_at: "2099-01-01" };
  const open = async (extra) => { const w = await composer({ rows: [{ ...row, ...extra }] }); await w.p.openMailDraft("d1"); return w; };
  const waiting = (await open({ send_state: null })).opened[0];
  assert.deepEqual([waiting.quoteSendFor, waiting.clientSendId, waiting.fromAccountId], [JOB, SENT_ID, "fenceflow"]);
  assert.equal((await open({ send_state: "sending" })).opened[0].clientSendId, SENT_ID);
  assert.equal((await open({ send_state: "failed" })).opened[0].clientSendId, null);
  assert.match(grab("openCompose"), /clientSendId: o\.clientSendId \|\| crypto\.randomUUID\(\)/);
});

test("a letter already sent is not offered as a draft again", async () => {
  const w = await composer({ rows: [{ id: "d1", send_state: "sent", send_at: "2026-01-01" }] });
  await w.p.openMailDraft("d1");
  assert.deepEqual([w.opened, w.notes], [[], [DICT.en.mailDraftGone, "reload"]]);

  let filter = null;
  const q = { select: () => q, or: (f) => { filter = f; return q; }, order: () => q, limit: async () => ({ data: [], error: null }) };
  await load(["loadMailDrafts"], { db: { from: () => q }, MAIL_PAGE: 50, mailView: { seq: 1 }, $: () => ({ style: {} }), paintMailDrafts() {} },
    "let mailListRepaint;").loadMailDrafts(1);
  // neq alone would drop every ordinary draft: null is not "not sent" in SQL.
  assert.equal(filter, "send_state.is.null,send_state.neq.sent");
});
