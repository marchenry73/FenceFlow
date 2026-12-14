// Changing an email that is waiting to go out, and three smaller office faults
// found in the same review. Runs the page's own code against a fake table.
//
//   node --test --import ./scripts/sandbox/register.mjs tests/a529-a-scheduled-email-being-edited.test.mjs
//
// THE DEFECTS. Autosave wrote half a sentence into the row the sweep was about
// to send. When the sweep sent the old version while he typed, pressing Send
// said "Sent" and threw away what he had written. A quote email reopened from
// Drafts was no longer a quote, so sending it left the job "not sent". And the
// line saying the letter has no payment link was gone after the first autosave.
import { test } from "node:test";
import assert from "node:assert/strict";
import { load, src } from "./a27-pricelist-lib.mjs";

const DICT = {};
for (const l of ["en", "es", "fr"]) DICT[l] = (await import(`../website/js/i18n/${l}.mjs`)).default;
const OLD_ID = "11111111-0000-4000-8000-000000000001", JOB = "22222222-0000-4000-8000-000000000002";
const WHEN = "2099-01-05T13:00:00.000Z";
const WAITING = { id: "d1", to_text: "jane@example.org", cc_text: "", bcc_text: "", subject: "Your fence", body: "OLD",
  job_sync_id: JOB, account_id: null, quote_send_for: JOB, client_send_id: OLD_ID, send_at: WHEN, send_state: null };

// Cut by its last line: it has "{{" in a string, which the brace counter of the
// shared helper cannot follow.
const SEND = src.slice(src.indexOf("async function sendCompose()"), src.indexOf("function composeSent("));

function office({ rows = [], lang = "en", answer = null } = {}) {
  const els = {}, notes = [], sent = [];
  const $ = (id) => (els[id] ??= { value: id === "mc_from" ? "fenceflow" : "", style: {}, textContent: "", className: "",
    classList: { add() {}, remove() {} }, focus() {}, setSelectionRange() {} });
  const tr = (k, ...a) => { let i = 0; return String(DICT[lang][k] ?? k).replace(/%s/g, () => a[i++]); };
  const table = rows.map((r) => ({ ...r }));
  const from = () => {
    let op = "select", payload, one = false;
    const tests = [];
    const run = async () => {
      if (op === "insert") { const row = { id: "d" + (table.length + 1), ...payload }; table.push(row); return { data: row, error: null }; }
      const hit = table.filter((r) => tests.every((t) => t(r)));
      if (op === "update") hit.forEach((r) => Object.assign(r, payload));
      return { data: one ? hit[0] ?? null : hit, error: null };
    };
    const q = { select: () => q, eq: (k, v) => { tests.push((r) => r[k] === v); return q; },
      is: (k, v) => { tests.push((r) => (r[k] ?? null) === v); return q; },
      update: (p) => { op = "update"; payload = p; return q; }, insert: (p) => { op = "insert"; payload = p; return q; },
      maybeSingle: () => { one = true; return run(); }, then: (a, b) => run().then(a, b) };
    return q;
  };
  const p = load(["openCompose", "openMailDraft", "mailDraftParent", "saveComposeDraft", "composeEarlierWent", "scheduleCompose", "closeCompose",
    "composeSnapshot", "composeDirty", "composeFileCount", "composeFileBytes"], {
    $, tr, db: { from }, msg: (id, text) => { $(id).textContent = text; }, setT() {}, plainError: String, cleanLine: String,
    parseAddressList: (s) => ({ ok: String(s).split(",").map((x) => x.trim()).filter(Boolean), bad: [] }),
    profile: { company_id: "C", id: "U" }, dateLocale: () => "en-US", loadMailStatus: async () => {}, loadMailTemplates() {}, loadMailPeople() {}, refreshFailedMail() {}, loadMailThreads() {},
    renderComposeFiles() {}, renderComposeJob() {}, renderComposeFrom() {}, mailSyncNote: (t) => notes.push(t), canUseMail: true, setTimeout: () => 0,
    MAIL_LIMITS: { maxRecipientsFenceflow: 9, maxRecipientsSmtp: 9, subjectMaxChars: 300, textMaxBytes: 1e5, maxAttachments: 9, attachmentsTotalBytes: 9 },
    unfilledPlaceholders: () => [], composeSent: (c) => { c.done = true; sent.push("composeSent"); },
    mailFn: async (_n, payload) => { sent.push(payload); return answer(payload); }, mailErrorText: () => "refused",
  }, `let mailDraftTimer = null, mailCompose = null, mailThread = null, mailView = {};\n${SEND}`, { c: "() => mailCompose", sendCompose: "sendCompose" });
  return { p, $, table, notes, sent, said: () => $("mc_msg").textContent };
}

test("opening a waiting email says when it goes; the first change takes the time off, and says so", async () => {
  for (const lang of ["en", "es", "fr"]) {
    const w = office({ rows: [WAITING], lang });
    await w.p.openMailDraft("d1");
    assert.ok(w.said().startsWith(DICT[lang].mailDraftIsScheduled.split("%s")[0]) && w.said().includes("2099"), w.said());
    await w.p.closeCompose();
    assert.equal(w.table[0].send_at, WHEN, "looking at it changes nothing");

    await w.p.openMailDraft("d1");
    w.$("mc_body").value = "Half a sen";
    assert.equal(await w.p.saveComposeDraft(), true);
    assert.deepEqual([w.table[0].body, w.table[0].send_at], ["Half a sen", null]);
    assert.ok(w.said().includes(DICT[lang].mailDraftUnscheduled));
    w.$("mc_body").value = "Half a sentence";
    await w.p.saveComposeDraft();
    assert.ok(w.said().includes(DICT[lang].mailDraftUnscheduled), "and after the next save too");
    await w.p.closeCompose();
    assert.ok(w.notes.at(-1).includes(DICT[lang].mailDraftUnscheduled));
  }
});

test("choosing a time again schedules the new words, as the same quote", async () => {
  const w = office({ rows: [WAITING] });
  await w.p.openMailDraft("d1");
  w.$("mc_body").value = "NEW";
  w.$("mc_when").value = "2099-02-01T08:00";
  await w.p.scheduleCompose();
  assert.equal(w.table.length, 1);
  assert.deepEqual([w.table[0].body, w.table[0].send_at, w.table[0].quote_send_for], ["NEW", new Date("2099-02-01T08:00").toISOString(), JOB]);
});

test("if the old version went while he typed, his words are kept as a new draft and nothing is scheduled", async () => {
  for (const state of ["sending", "sent"]) {
    const w = office({ rows: [WAITING] });
    await w.p.openMailDraft("d1");
    w.table[0].send_state = state;
    w.$("mc_body").value = "NEW";
    w.$("mc_when").value = "2099-02-01T08:00";
    await w.p.scheduleCompose();
    assert.equal(w.table[0].body, "OLD", "the letter that went is left as it went");
    assert.deepEqual([w.table[1].body, w.table[1].send_at], ["NEW", null]);
    assert.ok(w.said().includes(DICT.en.mailScheduledWent));
    assert.notEqual(w.p.c().clientSendId, OLD_ID);
    w.$("mc_body").value = "NEW 2";
    await w.p.saveComposeDraft();
    assert.deepEqual([w.table.length, w.table[1].body], [2, "NEW 2"]);
  }
  const gone = office({ rows: [WAITING] });
  await gone.p.openMailDraft("d1");
  gone.table.length = 0;
  gone.$("mc_body").value = "NEW";
  assert.equal(await gone.p.saveComposeDraft(), false);
  assert.equal(gone.said(), DICT.en.mailDraftGone, "control: deleted is not the same as sent");
});

test("Send does not say Sent about the version that was scheduled", async () => {
  const went = (p) => p.client_send_id === OLD_ID ? { status: 200, body: { ok: true, duplicate: true, state: "sent" } } : { status: 200, body: { ok: true, state: "sent" } };
  const w = office({ rows: [WAITING], answer: went });
  await w.p.openMailDraft("d1");
  w.$("mc_body").value = "NEW";
  await w.p.sendCompose();
  assert.equal(w.said(), DICT.en.mailScheduledWent);
  assert.ok(!w.sent.includes("composeSent"));
  await w.p.sendCompose();
  assert.equal(w.sent.at(-1), "composeSent", "the second press sends it, as its own email");
  assert.equal(w.sent.at(-2).text, "NEW");

  const same = office({ rows: [WAITING], answer: went });
  await same.p.openMailDraft("d1");
  await same.p.sendCompose();
  assert.equal(same.sent.at(-1), "composeSent", "unchanged: what went is what he is looking at");
});

test("a quote closed and reopened is still that quote, and a line about the letter survives an autosave", async () => {
  const w = office();
  await w.p.openCompose({ to: "jane@example.org", subject: "Quote", body: "Hi", jobSyncId: JOB, quoteSendFor: JOB, notice: "No payment link." });
  w.$("mc_body").value = "Hi Jane";
  await w.p.saveComposeDraft();
  assert.equal(w.table[0].quote_send_for, JOB);
  assert.ok(!("send_at" in w.table[0]));
  assert.match(w.said(), /No payment link\.$/);
  await w.p.closeCompose();
  await w.p.openMailDraft(w.table[0].id);   // the page picks a new draft's id. a617.
  assert.equal(w.p.c().quoteSendFor, JOB);
  const plain = office();
  await plain.p.openCompose({ to: "a@example.org" });
  plain.$("mc_body").value = "x";
  await plain.p.saveComposeDraft();
  assert.ok(!("quote_send_for" in plain.table[0]), "control: an ordinary letter is not a quote");
});

// ------------------------------------------------------- the other three faults

test("deleting a job closes its links even for somebody who may not see payments", async () => {
  const run = async (seesMoney) => {
    const closed = [], q = { select: () => q, eq: () => q, then: (ok) => ok({ data: [], error: null }) };
    await load(["closeLinksOfDeletedJob"], { db: { from: () => q }, hasPerm: () => seesMoney, tr: String, savedNote() {},
      closeCancelledLinks: async (j) => { closed.push(j.sync_id); return "closed"; } }).closeLinksOfDeletedJob({ sync_id: "J" });
    return closed.length;
  };
  assert.deepEqual([await run(false), await run(true)], [1, 0]);
});

test("a cancelled job is not missing its sign-off, and QuickBooks gets an invoice for what was kept", async () => {
  assert.match(src, /add\('completedNoSignoff', jobs\.filter\(j => j\.status === 'COMPLETED' && !j\.final_sign_off_at && !j\.cancelled_at\)\)/);
  const files = {};
  const job = (o) => ({ id: 1, customer_name: "Pat", status: "DECLINED", ...o });
  await load(["exportQuickBooks"], { loadWarnings: [], ensureFullPayments: async () => {}, jobs: [job({ cancelled_at: WHEN, owed: 120 }), job({ id: 2, owed: 900 }),
    job({ id: 3, status: "ACCEPTED", owed: 500 }), job({ id: 4, cancelled_at: WHEN, owed: 0 })], payments: [], jobBySync: () => null,
    owedAgainstOf: (j) => j.owed, downloadCsv: (name, _h, rows) => { files[name] = rows; }, msg() {}, tr: String }).exportQuickBooks();
  assert.deepEqual(files["quickbooks-invoices.csv"].map((r) => [r[0], r[5]]), [["FF-0001", "120.00"], ["FF-0003", "500.00"]]);
});
