// THE SAME HOURS ARE NOT PAID TWICE WITHOUT A WORD.
//
// "Sign off everything with nothing flagged" could take a shift that overlaps
// another one: with a job picked in the filter the other half was not looked
// at, and the second short shift inside a long one was never compared with it.
//
// Runs the page's own functions on made-up shifts. No network.
//   node --test tests/a675-the-same-hours-are-not-paid-twice.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { load, src, loadTL } from "./a27-pricelist-lib.mjs";

const d = (s) => (s ? new Date(s) : null);
const at = (h, day = 10) => new Date(2026, 11, day, h).toISOString();
const shift = (id, from, to, over = {}) => ({ id, sync_id: "S" + id, employee_sync_id: "E1", job_sync_id: "J1",
  started_at: at(from), ended_at: to === null ? null : at(to), ...over });
const YES = { approved_at: at(20) }, NO = { rejected_at: at(20) };

function page(times, extra = {}) {
  return load(["blankWorkerId", "shiftState", "isPayableShift", "findTimeOverlaps", "overlapsAmong", "countPaidTwice",
    "shiftInTheWay", "onDecideShift"], { d, times, dateLocale: () => "en-US", shiftWhoName: () => "Ana",
    tr: (k, ...a) => [k, ...a].join("|"), ...extra });
}
const flagged = (times, pool = times) => [...page(times).findTimeOverlaps(pool)].sort();

test("every short shift inside a long one is found, not only the first", () => {
  assert.deepEqual(flagged([shift(1, 7, 17), shift(2, 8, 9), shift(3, 10, 11), shift(4, 18, 19)]), [1, 2, 3]);
});

test("the other half of a pair is found when it is on another job or outside the dates shown", () => {
  const a = shift(1, 7, 12), b = shift(2, 11, 15, { job_sync_id: "J2" });
  assert.ok(flagged([a, b], [a]).includes(1));
});

test("back to back, two people, nobody's shifts, a running clock and a refused shift are not overlaps", () => {
  assert.deepEqual(flagged([shift(1, 7, 12), shift(2, 12, 15)]), []);
  assert.deepEqual(flagged([shift(1, 7, 12), shift(2, 8, 15, { employee_sync_id: "E2" })]), []);
  assert.deepEqual(flagged([shift(1, 7, 12, { employee_sync_id: "" }), shift(2, 8, 15, { employee_sync_id: null })]), []);
  assert.deepEqual(flagged([shift(1, 7, 12), shift(2, 8, null)]), []);
  assert.deepEqual(flagged([shift(1, 7, 12), shift(2, 8, 15, NO)]), [], "the good one must not stay flagged for ever");
});

test("pay counts only pairs where both are signed off", () => {
  const twice = (...times) => page(times).countPaidTwice(times.filter((t) => t.approved_at));
  assert.equal(twice(shift(1, 7, 12, YES), shift(2, 11, 15, YES)), 2);
  assert.equal(twice(shift(1, 7, 12, YES), shift(2, 11, 15)), 0);
});

async function sign(times, yes) {
  const asked = [], sent = [];
  const p = page(times, { canCorrectTime: () => true, msg() {}, renderTime() {}, window: {},
    ask: async (q) => { asked.push(q.body); return yes; },
    decideShift: async (t) => { sent.push(t.id); return { ok: true }; } });
  await p.onDecideShift("S2", true);
  return { asked, sent };
}

test("signing off on top of signed-off hours asks first, and No sends nothing", async () => {
  const pair = [shift(1, 7, 12, YES), shift(2, 11, 15)];
  const no = await sign(pair, false);
  assert.equal(no.asked.length, 1);
  assert.match(no.asked[0], /^timeSignOverlapBody\|Ana\|/);
  assert.deepEqual(no.sent, []);
  assert.deepEqual((await sign(pair, true)).sent, [2]);
});

test("nothing is asked when the other one is still waiting, or neither has a worker", async () => {
  for (const pair of [[shift(1, 7, 12), shift(2, 11, 15)],
    [shift(1, 7, 12, { ...YES, employee_sync_id: "" }), shift(2, 11, 15, { employee_sync_id: "" })]]) {
    const w = await sign(pair, true);
    assert.deepEqual([w.asked, w.sent], [[], [2]]);
  }
});

test("the row, the Pay tab and the payroll file say it, in three languages", () => {
  assert.match(src, /timeOverlapIds\.has\(t\.id\)\s*\? `<div><span class="pill no">\$\{esc\(tr\('timeOverlapTag'\)\)\}/);
  assert.match(src, /const twice = countPaidTwice\(done\);/);
  assert.match(src, /const twice = countPaidTwice\(approved\);\s*if \(twice\) notes\.push\(tr\('payOverlapLine', twice\)\);/);
  const TL = loadTL();
  for (const k of ["timeOverlapTag", "timeSignOverlapBody", "payOverlapLine"]) for (const lang of ["es", "fr"]) {
    assert.ok(TL[lang][k] && TL[lang][k] !== TL.en[k], lang + " " + k);
    assert.equal((TL[lang][k].match(/%s/g) || []).length, (TL.en[k].match(/%s/g) || []).length, lang + " " + k);
  }
});
