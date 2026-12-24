// a742: "Mark as sent" / "Copy link" in the New client wizard keeps the
// wizard's copy of the job in step with the stored row.
//
// Review, 24 Dec (the 4-step wizard of 22 Dec, not live). Three faults:
//  1. wizMarkSent writes twice: the stamp (wizPatchJob, which takes the row
//     back) and then the status, Draft to Quote Sent (markSentUnlessAgreed,
//     which took back only the id). A status change moves jobs.updated_at, so
//     the wizard kept the older one. "Change" on Price and then "Looks right"
//     sends that to price-job as expected_updated_at: answered "somebody else
//     changed this job", every time, until the wizard was opened again.
//  2. wizPatchJob read the global `wiz` after its wait. A wizard closed in
//     that moment made it throw, so the status write never ran: the job was
//     stamped as sent and still Draft. A wizard opened on ANOTHER job in that
//     moment took this job's row, id included, onto its own job.
//  3. The first "Copy link" with no signal: the stamp failed and nothing was
//     said (the link is in the customer's hands, the job reads "not sent yet").
//
// Runs the page's own functions against a fake database. No network.
import { test } from "node:test";
import assert from "node:assert/strict";
import { grab, load, src } from "./a27-pricelist-lib.mjs";

const AT = "2026-12-01T15:00:00Z";

/** A jobs table of one or two rows whose edit clock moves on every write that lands. */
function world({ text = src, stampFails = false } = {}) {
  let tick = 1, release = null, waiting = null;
  const rows = [
    { id: 1, sync_id: "J1", status: "DRAFT", quote_sent_at: null, quote_approved_at: null, signed_at: null, cancelled_at: null, updated_at: "t1" },
    { id: 2, sync_id: "J2", status: "DRAFT", quote_sent_at: null, quote_approved_at: null, signed_at: null, cancelled_at: null, updated_at: "t1" },
  ];
  const writes = [];
  const db = { from: () => ({ update: (patch) => {
    const tests = [];
    const q = {
      eq: (k, v) => { tests.push((r) => r[k] === v); return q; },
      in: (k, l) => { tests.push((r) => l.includes(r[k])); return q; },
      is: (k, v) => { tests.push((r) => r[k] === v); return q; },
      select: (cols) => { q.cols = cols ? cols.split(",").map((c) => c.trim()) : null; return q; },
      maybeSingle: () => { q.one = true; return q; },
      then: (a, b) => run().then(a, b),
    };
    const run = async () => {
      if (waiting) await waiting;                 // the test holds the answer back
      if (stampFails && "quote_sent_at" in patch) return { data: null, error: { message: "Failed to fetch" } };
      const hit = rows.filter((r) => tests.every((t) => t(r)));
      hit.forEach((r) => Object.assign(r, patch, { updated_at: "t" + (++tick) }));
      writes.push(Object.keys(patch).join(","));
      const out = hit.map((r) => (q.cols ? Object.fromEntries(q.cols.map((c) => [c, r[c]])) : { ...r }));
      return { data: q.one ? out[0] ?? null : out, error: null };
    };
    return q;
  } }) };
  const job = { ...rows[0] }, msgs = [], drawn = [];
  const page = load(["markSentUnlessAgreed", "wizMarkSent", "wizPatchJob"], {
    db, jobs: [job], WIZ0: { job }, wizRenderStep: async () => { drawn.push(1); }, msg: (...a) => msgs.push(a), tr: (k) => k,
  }, "let wiz = WIZ0;", { close: "(() => { wiz = null; })", open: "((w) => { wiz = w; })" }, text);
  return {
    rows, job, page, msgs, drawn, writes,
    hold() { waiting = new Promise((r) => { release = r; }); },
    letGo() { const r = release; waiting = null; release = null; r(); },
  };
}

test("Mark as sent: the wizard's job carries the row's own updated_at after BOTH writes", async () => {
  const w = world();
  await w.page.wizMarkSent(true);
  assert.deepEqual(w.writes, ["quote_sent_at", "status"]);
  assert.equal(w.rows[0].status, "SENT");
  assert.equal(w.job.status, "SENT");
  assert.equal(w.rows[0].updated_at, "t3", "the status write moved the edit clock again");
  assert.equal(w.job.updated_at, w.rows[0].updated_at, "what Price sends to price-job as expected_updated_at");
  assert.equal(w.drawn.length, 1);
  assert.equal(w.msgs.length, 0);
});

test("THE FAULT, with the status write taking back only the id: the wizard is one edit behind", async () => {
  const old = src.replace(".select('id, status, updated_at');", ".select('id');");
  assert.notEqual(old, src, "the page reads the status write back");
  const w = world({ text: old });
  await w.page.wizMarkSent(true);
  assert.equal(w.rows[0].updated_at, "t3");
  assert.equal(w.job.updated_at, "t2", "price-job would answer 409 to this");
});

test("a job that was already Quote Sent, or approved meanwhile: nothing moved, nothing made up", async () => {
  const w = world();
  Object.assign(w.rows[0], { status: "ACCEPTED", quote_approved_at: AT });
  await w.page.wizMarkSent(true);
  assert.equal(w.rows[0].status, "ACCEPTED");
  assert.equal(w.job.updated_at, w.rows[0].updated_at, "still the stamp's own row");
  assert.notEqual(w.job.status, "SENT", "the wizard does not draw a status the row does not have");
});

test("the wizard closed while the stamp is on its way: the job still becomes Quote Sent", async () => {
  const w = world();
  w.hold();
  const going = w.page.wizMarkSent(true);
  w.page.close();
  w.letGo();
  await going;                                    // threw "cannot read properties of null" before
  assert.deepEqual(w.writes, ["quote_sent_at", "status"]);
  assert.equal(w.rows[0].status, "SENT");
  assert.ok(w.rows[0].quote_sent_at);
  assert.equal(w.drawn.length, 0, "nothing is drawn into a closed wizard");
});

test("another job's wizard opened meanwhile: it does not take this job's row", async () => {
  const w = world();
  const other = { ...w.rows[1] };
  w.hold();
  const going = w.page.wizMarkSent(true);
  w.page.close();
  w.page.open({ job: other });
  w.letGo();
  await going;
  assert.deepEqual([other.id, other.sync_id, other.status, other.quote_sent_at], [2, "J2", "DRAFT", null]);
  assert.equal(w.rows[1].status, "DRAFT");
  assert.equal(w.rows[0].status, "SENT");
  assert.equal(w.job.status, "SENT", "the first job's own object is the one kept up to date");
  assert.equal(w.drawn.length, 0);
});

test("a stamp that did not land is answered, so the first Copy link can say so", async () => {
  const w = world({ stampFails: true });
  const failed = await w.page.wizMarkSent(false);
  assert.equal(failed && failed.message, "Failed to fetch");
  assert.equal(w.msgs.length, 0, "Copy says it in its own words, below");
  assert.equal(w.rows[0].status, "DRAFT");
  const announced = world({ stampFails: true });
  await announced.page.wizMarkSent(true);
  assert.equal(announced.msgs.length, 1, "Mark as sent says it as before");
  assert.equal((await world().page.wizMarkSent(false)), undefined, "nothing when it landed");

  const copy = grab("wizWireSend");
  assert.match(copy, /const unsent = !wiz\.job\.quote_sent_at, failed = unsent && await wizMarkSent\(false\);\s*if\(failed && wiz === started\) msg\('wizMsg', tr\('quoteLinkStampFailed'\), 'err'\);/);
  assert.match(copy, /else if\(!unsent && copied\)\{/, "a later copy still restarts the 30 days, and only then");
});

test("wizPatchJob holds the job before its wait and never reads the wizard after it", () => {
  const fn = grab("wizPatchJob");
  const wait = fn.indexOf("await db.from('jobs')");
  assert.ok(fn.indexOf("const job = wiz.job;") > 0 && fn.indexOf("const job = wiz.job;") < wait);
  assert.doesNotMatch(fn.slice(wait).replace(/\/\/.*$/gm, ""), /\bwiz\b/);
});
