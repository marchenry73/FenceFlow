// a744: the office can give a quote a NEW link (owner's list, 21 Dec, item 2:
// "a quote-link holder can keep the real customer locked out a day at a time").
//
// Review, 24 Dec. The office's "Clear the lock" (a724, r126) lifts a lock, but
// whoever holds the link can lock it again with five requests a minute later,
// for a day, as often as the office clears it. Nothing can stop that while
// they hold a link that works. "Make a new link" on the same strip gives the
// job a fresh quote_token: the old link stops opening for everyone, the
// office sends the new one, and nobody else can lock it.
//
// No SQL: quote_token is a column a login that sees money may write;
// hold_money_columns puts it back, without an error, for any other login, so
// the answer is judged by what was stored. The library runs against a fake
// database; the page's function is cut out of dashboard.html and run with
// stubs. Nothing touches a network.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { grab, load, src as DASH, tlLangText } from "./a27-pricelist-lib.mjs";
import { mayClearQuoteLock, newQuoteToken, renewQuoteLink } from "../website/js/lib/quote-lock.mjs";

const read = (p) => readFileSync(new URL("../" + p, import.meta.url), "utf8");
const OLD = "0b7440000-0000-4000-8000-00000000000a".slice(1);
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

/** jobs with one row. `held`: the database puts the token back (a login that may not write money columns). */
function fakeDb({ held = false, error = null, gone = false, throws = false } = {}) {
  const row = { id: "job-1", quote_token: OLD, deleted_at: null };
  const sent = [];
  const db = { from: (table) => ({ update: (patch) => {
    const filters = [];
    const q = {
      eq: (k, v) => { filters.push([k, v]); return q; },
      is: (k, v) => { filters.push([k, v]); return q; },
      select: async (cols) => {
        sent.push({ table, patch, filters, cols });
        if (throws) throw new Error("Failed to fetch");
        if (error) return { data: null, error };
        if (gone) return { data: [], error: null };
        if (!held) Object.assign(row, patch);
        return { data: [{ id: row.id, quote_token: row.quote_token }], error: null };
      },
    };
    return q;
  } }) };
  return { db, row, sent };
}

test("a new token is a random UUID, never the old one twice, and null where the browser cannot make one", () => {
  const a = newQuoteToken(), b = newQuoteToken();
  assert.match(a, UUID);
  assert.match(b, UUID);
  assert.notEqual(a, b);
  assert.equal(newQuoteToken({}), null);
  assert.equal(newQuoteToken({ randomUUID: () => "not-a-uuid" }), null, "something that is no UUID is never stored as a link");
  assert.equal(newQuoteToken({ randomUUID: () => { throw new Error("insecure context"); } }), null);
  assert.equal(newQuoteToken({ randomUUID: () => "0B744000-0000-4000-8000-00000000000A" }), "0b744000-0000-4000-8000-00000000000a");
});

test("renewQuoteLink writes the one column on the one live job and answers the token only when it was stored", async () => {
  const token = newQuoteToken();
  const w = fakeDb();
  assert.equal(await renewQuoteLink(w.db, "job-1", token), token);
  assert.equal(w.row.quote_token, token);
  assert.deepEqual(w.sent, [{ table: "jobs", patch: { quote_token: token }, filters: [["id", "job-1"], ["deleted_at", null]], cols: "id, quote_token" }]);

  // A login the database does not trust with money columns: the write "succeeds" and changes nothing.
  const held = fakeDb({ held: true });
  assert.equal(await renewQuoteLink(held.db, "job-1", token), false);
  assert.equal(held.row.quote_token, OLD);
  assert.equal(await renewQuoteLink(fakeDb({ gone: true }).db, "job-1", token), false, "a job in the trash, or not this company's");
  assert.deepEqual(await renewQuoteLink(fakeDb({ error: { message: "duplicate key" } }).db, "job-1", token), { error: "duplicate key" });
  assert.deepEqual(await renewQuoteLink(fakeDb({ throws: true }).db, "job-1", token), { error: "Failed to fetch" });
  const none = fakeDb();
  assert.deepEqual(await renewQuoteLink(none.db, "job-1", null), { error: "no token" });
  assert.equal(none.sent.length, 0, "nothing is written without a token");
});

/** The page's click handler with the real library, a fake database and a fake sheet. */
function page({ role = "OWNER", say = true, dbOpts = {}, token = "1b744000-0000-4000-8000-00000000000b" } = {}) {
  const w = fakeDb(dbOpts), els = {}, notes = [], painted = [], asked = [];
  const $ = (id) => (els[id] ??= { id, textContent: "", disabled: false, style: {} });
  const job = { id: "job-1", quote_token: OLD };
  const fns = load(["renewQuoteLinkOfOpenJob"], {
    $, db: w.db, profile: { role }, mayClearQuoteLock, renewQuoteLink, newQuoteToken: () => token,
    confirm: (q) => { asked.push(q); return say; }, tr: (k, ...a) => [k, ...a].join("|"), plainError: (e) => e,
    msg: (box, text, kind) => notes.push([box, text, kind]),
    quoteLinkFor: (j) => "https://office.test/quote.html?t=" + j.quote_token,
    paintQuotePhoneLock: async (j, keep) => { painted.push([j.id, keep]); },
    JOB: job,
  }, "let openJob = JOB;", { leave: "(() => { openJob = { id: 'job-2', quote_token: 'x' }; })" });
  return { ...fns, ...w, els, notes, painted, asked, job, token, $ };
}

test("Make a new link: asked first, stored, the job and the link on screen carry the new one, and the office is told what to do", async () => {
  const p = page();
  await p.renewQuoteLinkOfOpenJob();
  assert.deepEqual(p.asked, ["qLockNewLinkAsk"]);
  assert.equal(p.row.quote_token, p.token);
  assert.equal(p.job.quote_token, p.token, "Copy link and Email now hand out the new link");
  assert.equal(p.els.q_link.textContent, "https://office.test/quote.html?t=" + p.token);
  assert.deepEqual(p.painted, [["job-1", true]], "the strip is read again and keeps its message");
  assert.deepEqual(p.notes, [["q_phone_lock_msg", "qLockNewLinkDone", "ok"]]);
});

test("No in the question, or a login that is neither owner nor manager: nothing is written", async () => {
  const no = page({ say: false });
  await no.renewQuoteLinkOfOpenJob();
  assert.equal(no.sent.length, 0);
  assert.equal(no.job.quote_token, OLD);
  for (const role of ["SALES", "ACCOUNTANT", "CREW", "FOREMAN", null, ""]) {
    const p = page({ role });
    await p.renewQuoteLinkOfOpenJob();
    assert.deepEqual([p.sent.length, p.asked.length, p.job.quote_token], [0, 0, OLD], String(role));
  }
});

test("a link that was NOT stored is never shown as the new link, and the reason is said", async () => {
  for (const [dbOpts, text] of [
    [{ held: true }, "qLockNewLinkNone"],
    [{ gone: true }, "qLockNewLinkNone"],
    [{ error: { message: "boom" } }, "qLockNewLinkFailed|boom"],
    [{ throws: true }, "qLockNewLinkFailed|Failed to fetch"],
  ]) {
    const p = page({ dbOpts });
    await p.renewQuoteLinkOfOpenJob();
    assert.equal(p.job.quote_token, OLD, text);
    assert.equal(p.els.q_link, undefined, "the link on screen is left alone");
    assert.deepEqual(p.notes, [["q_phone_lock_msg", text, "err"]]);
    assert.equal(p.$("q_phone_newlink").disabled, false, "the button can be pressed again");
  }
  const old = page({ token: null });
  await old.renewQuoteLinkOfOpenJob();
  assert.equal(old.sent.length, 0);
  assert.deepEqual(old.notes, [["q_phone_lock_msg", "qLockNewLinkFailed|qLockNewLinkNoBrowser", "err"]]);
});

test("a second press while the first is on its way writes nothing more; another job opened meanwhile is not drawn over", async () => {
  const p = page();
  const first = p.renewQuoteLinkOfOpenJob(), second = p.renewQuoteLinkOfOpenJob();
  await Promise.all([first, second]);
  assert.equal(p.sent.length, 1);

  const q = page();
  const going = q.renewQuoteLinkOfOpenJob();
  q.leave();
  await going;
  assert.equal(q.job.quote_token, q.token, "the job it was pressed on has its new link");
  assert.equal(q.els.q_link, undefined, "the other job's sheet is untouched");
  assert.deepEqual([q.painted.length, q.notes.length], [0, 0]);
});

test("the strip: the button and its hint for the owner and a manager whenever a lock shows, with or without r126", () => {
  const strip = DASH.slice(DASH.indexOf('<div id="q_phone_lock"'), DASH.indexOf('<div class="msg err" id="q_block"'));
  assert.match(strip, /<button class="btn btn-sm btn-ghost" id="q_phone_newlink" type="button" style="display:none;[^"]*min-height:44px" data-t="qLockNewLinkBtn">/);
  assert.match(strip, /<div id="q_phone_newlink_hint" style="display:none;[^"]*overflow-wrap:anywhere" data-t="qLockNewLinkHint">/);
  assert.doesNotMatch(strip, /#[0-9a-fA-F]{3,6}\b|rgb\(/, "theme tokens only");
  // On the amber strip an outlined button takes the strip's own ink, in both themes.
  assert.match(DASH, /\n  #q_phone_lock \.btn-ghost\{border-color:var\(--warn\);color:var\(--warn-fg\)\}/);

  const paint = grab("paintQuotePhoneLock");
  assert.match(paint, /if \(!lock\) \{[^}]*newLink\(false\); return; \}/, "no lock, no button");
  const may = paint.indexOf("const may = mayClearQuoteLock(profile && profile.role);");
  const shown = paint.indexOf("newLink(may);");
  assert.ok(may > 0 && shown > may && shown < paint.indexOf("unlockAvailable(db)"), "decided by the role alone, before r126 is asked about");
  assert.match(DASH, /\$\('q_phone_newlink'\)\.addEventListener\('click', renewQuoteLinkOfOpenJob\);/);
  assert.equal((DASH.match(/update\(\{ quote_token/g) ?? []).length, 0, "one writer of the token, in quote-lock.mjs");
});

test("the old link is dead by construction: both customer doors find a job by its current token only", () => {
  const view = read("supabase/functions/quote-view/index.ts"), pay = read("supabase/functions/create-payment-link/index.ts");
  assert.ok((view.match(/\.eq\("quote_token", token\)/g) ?? []).length >= 1);
  assert.ok((pay.match(/\.eq\("quote_token", tok\)/g) ?? []).length >= 1);
  // The phone never sends a token back over the office's (it is not in its job row).
  assert.match(read("app/src/main/java/com/fenceestimator/app/cloud/SyncScope.kt"), /MONEY_KEYS_NOT_ON_CLOUD_JOB: Set<String> = setOf\("quote_token", "quote_viewed_at"\)/);
});

test("every new office text in en, es and fr", () => {
  const keys = ["qLockNewLinkHint", "qLockNewLinkBtn", "qLockNewLinkAsk", "qLockNewLinkDone", "qLockNewLinkFailed", "qLockNewLinkNone", "qLockNewLinkNoBrowser"];
  const used = [...DASH.matchAll(/(?:tr\(|data-t=")'?(qLockNewLink\w+)/g)].map((m) => m[1]);
  assert.deepEqual([...new Set(used)].sort(), [...keys].sort(), "every key is used, every used key is listed");
  for (const lang of ["en", "es", "fr"]) {
    const table = tlLangText(lang);
    for (const k of keys) assert.equal(table.split(`${k}:'`).length, 2, `${lang} ${k}`);
    assert.match(table, /qLockNewLinkFailed:'[^']*%s'/, lang);
  }
  // The page's own English is the key's English (a246 rule 8).
  assert.match(DASH, /data-t="qLockNewLinkBtn">Make a new link<\/button>/);
});
