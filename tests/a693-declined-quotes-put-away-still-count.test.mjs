// A DECLINED QUOTE PUT IN THE TRASH STILL COUNTS IN THE SALES FIGURES.
//
// The owner asked that a declined job could be hidden but kept in the system.
// The office and the phone both do that with the trash, and the page's job
// list leaves the trash out, so every "Yes, hide it" took a lost quote out of
// Reports: one quote fewer, the win rate higher, its lost reason gone.
//
// Runs the page's own code against made-up jobs. No network.
//   node --test --import ./scripts/sandbox/register.mjs tests/a693-declined-quotes-put-away-still-count.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { load, src } from "./a27-pricelist-lib.mjs";
import { isDeclinedAway, quoteHistoryJobs } from "../website/js/lib/declined-away.mjs";
import { lostRows } from "../website/js/lib/lost-reasons.mjs";

const DAY = "2026-11-10T15:00:00Z";
const job = (id, status, more = {}) => ({ id, sync_id: "J" + id, status, created_at: DAY, quote_sent_at: DAY, ...more });
const WON_1 = job(1, "ACCEPTED", { signed_at: DAY });
const WON_2 = job(2, "COMPLETED", { signed_at: DAY });
const LOST_LIVE = job(3, "DECLINED");
const LOST_AWAY = job(4, "DECLINED", { deleted_at: "2026-11-12T10:00:00Z" });
const MISTAKE_AWAY = job(5, "SENT", { deleted_at: "2026-11-12T10:00:00Z" });

const biz = load(["bizMs", "inWindow", "isWonJob", "wonAt", "quoteDeliveredAt", "bizHeadline"]);
const ctx = { from: Date.parse("2026-11-01T00:00:00Z"), to: Date.parse("2026-11-30T23:59:59Z"),
  runs: [], shifts: [], payments: [], feetOf: () => 0, hoursOf: () => 0, contractOf: () => 0, seeMoney: false };

test("only a declined job in the trash comes back, and once", () => {
  assert.equal(isDeclinedAway(LOST_AWAY), true);
  assert.equal(isDeclinedAway(LOST_LIVE), false, "not in the trash");
  assert.equal(isDeclinedAway(MISTAKE_AWAY), false, "put away for another reason");
  const live = [WON_1, WON_2, LOST_LIVE];
  const got = quoteHistoryJobs(live, [LOST_AWAY, MISTAKE_AWAY]);
  assert.deepEqual(got.map((j) => j.id), [1, 2, 3, 4]);
  // Restored between the two reads: in both lists, counted once, as the live row.
  const restored = { ...LOST_AWAY, deleted_at: null };
  assert.deepEqual(quoteHistoryJobs([...live, restored], [LOST_AWAY]).map((j) => j.id), [1, 2, 3, 4]);
  assert.equal(quoteHistoryJobs([...live, restored], [LOST_AWAY])[3], restored);
  // Nothing read from the trash, or the read failed: the live list as it is.
  assert.deepEqual(quoteHistoryJobs(live, null).map((j) => j.id), [1, 2, 3]);
});

test("hiding a declined quote no longer raises the win rate", () => {
  const before = biz.bizHeadline([WON_1, WON_2, LOST_LIVE], ctx);
  assert.equal(before.winRate.toFixed(1), "66.7", "the live list alone: the hidden quote is missing");
  const H = biz.bizHeadline(quoteHistoryJobs([WON_1, WON_2, LOST_LIVE], [LOST_AWAY, MISTAKE_AWAY]), ctx);
  assert.equal(H.delivered.length, 4);
  assert.equal(H.leads.length, 4);
  assert.equal(H.deliveredDeclined, 2);
  assert.equal(H.winRate, 50);
  assert.equal(H.decidedRate, 50);
});

test("its lost reason is counted", () => {
  const reasons = new Map([["4", "Price too high"]]);
  const lost = quoteHistoryJobs([WON_1, LOST_LIVE], [LOST_AWAY]).filter((j) => j.status === "DECLINED");
  const rows = lostRows(lost, (j) => reasons.get(String(j.id)) || "", () => "");
  assert.deepEqual(rows.map((r) => [r.reason, r.jobs.length]), [["Price too high", 1], ["", 1]]);
});

test("the page reads the declined jobs in the trash, and says so when it cannot", async () => {
  const calls = [];
  const chain = { select(c) { calls.push(["select", c]); return chain; },
    not(...a) { calls.push(["not", ...a]); return chain; }, eq(...a) { calls.push(["eq", ...a]); return chain; } };
  const ok = { data: [LOST_AWAY], error: null };
  const p = load(["loadDeclinedAway"], {
    JOB_COLUMNS: "id,sync_id,status,deleted_at", console: { warn() {} },
    db: { from: (t) => { calls.push(["from", t]); return chain; } },
    pagedRows: async (build) => { build(); return ok; },
  });
  assert.equal(await p.loadDeclinedAway(), ok);
  assert.deepEqual(calls, [["from", "jobs"], ["select", "id,sync_id,status,deleted_at"],
    ["not", "deleted_at", "is", null], ["eq", "status", "DECLINED"]]);
  const broken = load(["loadDeclinedAway"], { JOB_COLUMNS: "", console: { warn() {} },
    db: { from: () => { throw new Error("offline"); } }, pagedRows: async (build) => build() });
  const r = await broken.loadDeclinedAway();
  assert.equal(r.data, null);
  assert.match(r.error.message, /offline/);
});

test("the reports count them: the close rate, the business report and its lost reasons", () => {
  // Wired in loadAll: a failed read keeps the last list and is named, and test
  // data stays hidden by the same rule as the job list.
  assert.match(src, /declinedAway=visibleJobs\(took\('lwDeclinedAway', await declinedAwayLoad, declinedAway\), profile\?\.role, showTestPref\(\)\);/);
  assert.match(src, /const declinedAwayLoad = loadDeclinedAway\(\);/);
  assert.match(src, /const heroH = bizHeadline\(quoteHistoryJobs\(jobs, declinedAway\),/);
  assert.match(src, /const quoteJobs = quoteHistoryJobs\(jobs, declinedAway\);/);
  assert.match(src, /const uni = quoteJobs\.filter\(/);
  // Filtered by person: a hidden quote of theirs is still theirs.
  assert.match(src, /const empJobs = empId \? new Set\(\[\.\.\.quoteJobs\.filter\(j => j\.assigned_employee_sync_id === empId\)/);
  // The fix-it list stays on jobs that can be opened.
  assert.match(src, /const dh = dataHealth\(uni\.filter\(j => !j\.deleted_at\),/);
  assert.match(src, /import \{ quoteHistoryJobs \} from '\.\/js\/lib\/declined-away\.mjs';/);
});
