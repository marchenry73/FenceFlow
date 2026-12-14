// A reply saved as a draft is still a reply when it is opened again.
//
//   node --test --import ./scripts/sandbox/register.mjs tests/a518-a-reply-draft-stays-a-reply.test.mjs
//
// THE DEFECT. A reopened reply became a new email: it was sent outside the
// conversation, the next autosave wrote kind "new" over it, and Send later
// accepted it. The same autosave filed it under whichever conversation was open
// in the reader. A reopened forward lost its files without a word.
//
// Runs the page's own code against fake mail tables.
import { test } from "node:test";
import assert from "node:assert/strict";
import { load } from "./a27-pricelist-lib.mjs";

const DICT = {};
for (const l of ["en", "es", "fr"]) DICT[l] = (await import(`../website/js/i18n/${l}.mjs`)).default;
const STARTED = "2026-12-01T12:00:00Z";
const MESSAGES = [
  { id: "m-late", thread_id: "T1", from_address: "jane@example.org", received_at: "2026-12-02T09:00:00Z" },
  { id: "m-ours", thread_id: "T1", from_address: "office@example.com", received_at: "2026-12-01T11:00:00Z" },
  { id: "m-jane", thread_id: "T1", from_address: "Jane@Example.org", received_at: "2026-12-01T10:00:00Z" },
  { id: "m-old", thread_id: "T1", from_address: "jane@example.org", received_at: "2026-11-01T10:00:00Z" },
  { id: "m-other", thread_id: "T2", from_address: "jane@example.org", received_at: "2026-12-01T11:30:00Z" },
];
const REPLY = { id: "d1", kind: "reply", thread_id: "T1", to_text: "Jane <jane@example.org>", cc_text: "", bcc_text: "",
  subject: "Re: Fence", body: "Hi Jane", account_id: null, created_at: STARTED, updated_at: STARTED };

/** The mail tab with conversation T2 open in the reader. */
function office({ drafts = [], lang = "en", readError = null } = {}) {
  const els = {}, notes = [];
  const $ = (id) => (els[id] ??= { value: "", style: {}, textContent: "", className: "", classList: { add() {}, remove() {} }, focus() {}, setSelectionRange() {} });
  const tables = { mail_drafts: drafts.map((d) => ({ ...d })), mail_messages: MESSAGES };
  const tr = (k, ...a) => { let i = 0; return String(DICT[lang][k] ?? k).replace(/%s/g, () => a[i++]); };
  const from = (name) => {
    let rows = tables[name], op = "select", payload, one = false;
    const run = async () => {
      if (name === "mail_messages" && readError) return { data: null, error: { message: readError } };
      if (op === "insert") { const row = { id: "d" + (tables[name].length + 1), ...payload }; tables[name].push(row); return { data: row, error: null }; }
      if (op === "update") rows.forEach((r) => Object.assign(r, payload));
      return { data: one ? rows[0] ?? null : rows, error: null };
    };
    const q = { select: () => q, eq: (k, v) => { rows = rows.filter((r) => r[k] === v); return q; },
      lte: (k, v) => { rows = rows.filter((r) => Date.parse(r[k]) <= Date.parse(v)); return q; },
      order: (k, o) => { rows = [...rows].sort((a, b) => (o.ascending ? 1 : -1) * (Date.parse(a[k]) - Date.parse(b[k]))); return q; },
      limit: (n) => { rows = rows.slice(0, n); return q; },
      update: (p) => { op = "update"; payload = p; return q; }, insert: (p) => { op = "insert"; payload = p; return q; },
      maybeSingle: () => { one = true; return run(); }, then: (ok, no) => run().then(ok, no) };
    return q;
  };
  const p = load(["openCompose", "openMailDraft", "mailDraftParent", "saveComposeDraft", "scheduleCompose", "composeSnapshot", "composeDirty"], {
    $, tr, db: { from }, msg: (id, text) => { $(id).textContent = text; }, setT: (el, k) => { el.textContent = tr(k); },
    plainError: (m) => m, cleanLine: String, profile: { company_id: "C", id: "U" }, dateLocale: () => "en-US",
    loadMailStatus: async () => {}, loadMailTemplates() {}, loadMailPeople() {}, refreshFailedMail() {}, loadMailThreads() {}, renderComposeFiles() {}, renderComposeJob() {},
    renderComposeFrom: (v) => { $("mc_from").value = v; }, mailSyncNote: (t) => notes.push(t), canUseMail: true, setTimeout: () => 0,
  }, `let mailDraftTimer = null, mailCompose = null, mailThread = { id: "T2" };`, { c: "() => mailCompose" });
  return { p, $, notes, drafts: tables.mail_drafts };
}

test("a reopened reply answers the message it was written to, and stays in its conversation", async () => {
  const w = office({ drafts: [REPLY] });
  await w.p.openMailDraft("d1");
  // Not the newer one that came after the draft was started, not our own, not another conversation's.
  assert.equal(w.p.c().replyTo, "m-jane");
  assert.equal(w.$("mc_title").textContent, DICT.en.mailReplyTitle);

  w.$("mc_body").value = "Hi Jane, Tuesday works";
  assert.equal(await w.p.saveComposeDraft(), true);
  assert.deepEqual([w.drafts[0].kind, w.drafts[0].thread_id, w.drafts[0].body], ["reply", "T1", "Hi Jane, Tuesday works"]);

  await w.p.scheduleCompose();
  assert.equal(w.$("mc_msg").textContent, DICT.en.mailLaterNoReply);
});

test("when nobody in To wrote, the newest message of the conversation is answered", async () => {
  const w = office({ drafts: [{ ...REPLY, to_text: "someone.else@example.org" }] });
  await w.p.openMailDraft("d1");
  assert.equal(w.p.c().replyTo, "m-ours");
});

test("if the conversation cannot be read the draft is not opened as something else", async () => {
  const w = office({ drafts: [REPLY], readError: "offline" });
  await w.p.openMailDraft("d1");
  assert.deepEqual([w.p.c(), w.notes, w.drafts[0].kind], [null, ["offline"], "reply"]);
});

test("a reply whose conversation is gone, and an ordinary draft, open as a new email in no conversation", async () => {
  for (const d of [{ ...REPLY, thread_id: null }, { ...REPLY, kind: "new" }]) {
    const w = office({ drafts: [d] });
    await w.p.openMailDraft("d1");
    assert.equal(w.p.c().replyTo, null);
    w.$("mc_body").value = "changed";
    await w.p.saveComposeDraft();
    assert.deepEqual([w.drafts[0].kind, w.drafts[0].thread_id], ["new", null], "not filed under the conversation on screen");
  }
});

test("a reopened forward says its files are gone, in every language", async () => {
  for (const lang of ["en", "es", "fr"]) {
    const w = office({ lang, drafts: [{ ...REPLY, kind: "forward" }] });
    await w.p.openMailDraft("d1");
    assert.equal(w.$("mc_msg").textContent, DICT[lang].mailDraftNoFiles);
  }
  const plain = office({ drafts: [REPLY] });
  await plain.p.openMailDraft("d1");
  assert.equal(plain.$("mc_msg").textContent, "");
});

test("a fresh reply is filed under the conversation it was started from", async () => {
  const w = office();
  await w.p.openCompose({ to: "jane@example.org", replyToMessageId: "m-other" });
  w.$("mc_body").value = "Yes";
  await w.p.saveComposeDraft();
  assert.deepEqual([w.drafts[0].kind, w.drafts[0].thread_id], ["reply", "T2"]);
});
