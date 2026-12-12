// The office asks the server for a price or a refund and opens the next job
// before the answer comes. The answer was then drawn on that job's sheet: one
// customer's refund under another customer's name.
//
// Runs the page's own code against fake servers.
//   node --test tests/a539-a-late-answer-stays-off-the-next-jobs-sheet.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { load } from "./a27-pricelist-lib.mjs";

const A = { id: 1, sync_id: "A", updated_at: "a-version", email: "pat@example.org", customer_name: "Pat TESTONLY" };
const B = { id: 2, sync_id: "B", updated_at: "b-version", email: "sam@example.org", customer_name: "Sam TESTONLY" };
const OUTPUT = { status: 200, body: { output: { totals: { grand_total: 4321 } } } };

function world() {
  const els = {}, seen = { msgs: [], prices: [], letters: [], loads: 0, shown: [] };
  const $ = (id) => (els[id] ??= { innerHTML: "", textContent: "", className: "", style: {}, disabled: false, value: "",
    handlers: {}, addEventListener(t, f) { this.handlers[t] = f; }, insertAdjacentHTML() {}, classList: { contains: () => true } });
  let release, onSession = () => {};
  const answer = new Promise((r) => { release = r; });
  const page = load(["sheetStillOn", "repriceAtOffice", "keepOfficePrice", "showEstimateBreakdown", "loadCancellationTerms", "sendHoaLetter"], {
    $, tr: (k, ...a) => [k, ...a].join("|"), esc: String, money: (v) => "$" + v, fmtFeet: String, plainError: (s) => s, d: (v) => new Date(v),
    dateLocale: () => "en-US", canEdit: () => true, SUPA_URL: "https://fn.test", window: { FENCEFLOW_CONFIG: {} }, ask: async () => true,
    msg: (id, text, kind) => seen.msgs.push({ id, text, kind }), officePricingErrorMessage: () => "REFUSED",
    callPriceJob: (sid, mode, version) => { seen.prices.push([sid, mode, version]); return answer; },
    renderOfficePricingResult: (o, job) => `${job.customer_name} $${o.totals.grand_total}`,
    repricedNote: (j) => "priced " + j.customer_name, loadAll: async () => { seen.loads++; }, showJob: (id) => seen.shown.push(id),
    fetch: async (u, init) => { seen.letters.push(JSON.parse(init.body).job_sync_id); return new Response("{}", { status: 200 }); },
    db: {
      rpc: () => answer,
      auth: { getSession: async () => { onSession(); return { data: {} }; } },
      from: () => { const q = { select: () => q, eq: () => q, maybeSingle: async () => ({ data: { hoa_letter_sent_at: "2026-12-12T10:00:00Z" } }) }; return q; },
    },
  }, "let openJob = null, officePricing = null;", { open: "(j) => { openJob = j; }", held: "(() => officePricing)", hold: "(p) => { officePricing = p; }" });
  page.open({ ...A });
  return { page, $, seen, release, onSession: (f) => { onSession = f; } };
}

const asks = [
  ["the office's re-price preview", "repriceAtOffice", "officePricingResult", OUTPUT],
  ["the estimate breakdown", "showEstimateBreakdown", "jobEstBreakdownResult", OUTPUT],
  ["the cancellation figures", "loadCancellationTerms", "cancelLines", { data: [{ feet: 10, inconvenience: 10, retained: 60, paid: 500, refund_due: 440 }], error: null }],
];
for (const [what, fn, box, reply] of asks) {
  test(`${what}: not drawn on the next job's sheet, and no error is put there`, async () => {
    for (const late of [reply, fn === "loadCancellationTerms" ? { data: null, error: { message: "down" } } : { status: 500, body: {} }]) {
      const w = world(), going = w.page[fn]();
      w.page.open({ ...B });
      w.seen.msgs.length = 0;
      w.release(late);
      await going;
      assert.equal(w.$(box).innerHTML, "");
      assert.deepEqual(w.seen.msgs, []);
      assert.equal(w.page.held(), null, "nothing is left for 'Keep this price' to store");
    }
  });
  test(`${what}: control, drawn when the job is still open (repainted or not)`, async () => {
    const w = world(), going = w.page[fn]();
    w.page.open({ ...A });
    w.release(reply);
    await going;
    assert.notEqual(w.$(box).innerHTML, "");
  });
}

test("the preview's buttons work again after the answer is dropped", async () => {
  const w = world(), going = w.page.repriceAtOffice();
  w.page.open({ ...B });
  w.release(OUTPUT);
  await going;
  assert.equal(w.$("repriceOffice").disabled, false);
});

test("'Keep this price' answered after the next job was opened: stored, but not announced as that job's price", async () => {
  const w = world();
  w.page.hold({ jobSyncId: "A", expectedUpdatedAt: "a-version" });
  const going = w.page.keepOfficePrice();
  w.page.open({ ...B });
  w.seen.msgs.length = 0;
  w.release(OUTPUT);
  await going;
  assert.deepEqual(w.seen.prices, [["A", "commit", "a-version"]]);
  assert.equal(w.seen.loads, 1, "the list still refreshes");
  assert.deepEqual(w.seen.shown, [], "the other sheet, and what is typed in it, is left alone");
  assert.deepEqual(w.seen.msgs.map((m) => m.id), ["jobsMsg"]);
});

test("'Keep this price' with the job still open repaints it and says so there", async () => {
  const w = world();
  w.page.hold({ jobSyncId: "A", expectedUpdatedAt: "a-version" });
  const going = w.page.keepOfficePrice();
  w.release(OUTPUT);
  await going;
  assert.deepEqual(w.seen.shown, [1]);
  assert.deepEqual(w.seen.msgs.at(-1), { id: "jobMsg", text: "priced Pat TESTONLY", kind: "ok" });
});

test("the HOA letter is sent for the job that was asked about", async () => {
  const w = world();
  w.onSession(() => w.page.open({ ...B }));
  await w.page.sendHoaLetter();
  assert.deepEqual(w.seen.letters, ["A"]);
  assert.equal(w.$("hoaSentNote").textContent, "", "nor is its date written on the other sheet");
});
