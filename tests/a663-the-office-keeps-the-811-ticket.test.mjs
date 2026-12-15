// THE OFFICE SEES AND WRITES THE 811 TICKET.
//
// The phone writes a ticket number, a dig date and an expiry. The office's
// readiness list read only locate_called_at, which nothing fills in, so every
// job said "not called in", one with a ticket that had run out included. And
// the ticket could only be typed on a phone.
//
//   node --test tests/a663-the-office-keeps-the-811-ticket.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { load, src, loadTL } from "./a27-pricelist-lib.mjs";

const DAY = 86_400_000;
const at = (days) => new Date(Date.now() + days * DAY).toISOString();
const d = (s) => (s ? new Date(s) : null);

/** What the readiness list says about the locate of job `j`. */
function locate(j) {
  const page = load(["depositAskedOf", "jobReadiness"], {
    d, money: String, netPaid: () => 0, dateLocale: () => "en-US",
  });
  const item = page.jobReadiness({ sync_id: "J", ...j }, []).items.find((i) => i.label === "811 locate valid");
  const maps = ["RD_KEY_BY_LABEL", "RD_NAME_KEY", "RD_DO_KEY"].map((n) => src.match(new RegExp(`const ${n} = \\{[\\s\\S]*?\\};`))[0]).join("\n");
  const start = src.indexOf("function readyItemView(");
  const fn = src.slice(start, src.indexOf("\n}\n", start) + 2);
  const view = new Function("tr", "d", "dateLocale", `${maps}\n${fn}\nreturn readyItemView;`)((k) => k, d, () => "en-US");
  return { ok: item.ok, ...view(item, j) };
}

test("a ticket number is the call: it is read whether or not a called-at was stored", () => {
  const good = locate({ locate_ticket_no: "T-1", locate_expires_at: at(5) });
  assert.deepEqual([good.ok, good.state, good.chip, good.why], [true, "ready", "rd811Valid", "rdWhy811Until"]);
  const bare = locate({ locate_ticket_no: "T-1" });
  assert.deepEqual([bare.ok, bare.chip], [true, "rd811Called"]);
});

test("a ticket that ran out holds the job up, even where somebody said none was needed", () => {
  for (const extra of [{}, { locate_not_required: true }]) {
    const v = locate({ locate_ticket_no: "T-1", locate_expires_at: at(-1), ...extra });
    assert.deepEqual([v.ok, v.state, v.chip], [false, "blocked", "rd811Expired"]);
  }
});

test("before the dig date it is too early, unless the crew comes after it", () => {
  const ticket = { locate_ticket_no: "T-1", locate_dig_after: at(3), locate_expires_at: at(20) };
  for (const [scheduled_date, ok] of [[null, false], [at(1), false], [at(4), true]]) {
    const v = locate({ ...ticket, scheduled_date });
    assert.deepEqual([v.ok, v.state, v.chip, v.why, v.act], [ok, "waiting", "rd811Waiting", "rdWhy811From", "rdDo811Wait"]);
  }
});

test("no ticket: not called in, or not needed; a number of only spaces is no ticket", () => {
  for (const no of [null, "", "  "]) assert.equal(locate({ locate_ticket_no: no, locate_expires_at: at(-9) }).chip, "rd811NotCalled");
  const v = locate({ locate_not_required: true });
  assert.deepEqual([v.ok, v.state, v.chip], [true, "na", "jobOptNotRequired"]);
});

/** Opens a job holding `stored`, types `set`, saves; gives back what was sent. */
async function save({ stored = {}, set = {}, theirs = {} }) {
  const job = { id: 1, sync_id: "J1", customer_name: "Ana", status: "SENT", locate_ticket_no: "", locate_dig_after: null,
    locate_expires_at: null, scheduled_date: null, assigned_employee_sync_id: null, ...stored };
  const els = {}, sent = [], asked = [];
  const $ = (id) => (els[id] ??= { value: "", checked: false, disabled: false, type: "text", closest: () => null,
    previousElementSibling: { textContent: "label of " + id }, classList: { remove() {}, contains: () => false } });
  const page = load(["localDayInput", "scheduledDatePatch", "rememberJobSheetFill", "saveJob"], {
    $, tr: (k) => k, canEdit: () => true, num: Number, openJob: job, showJob() {}, J_TEXT: ["locate_ticket_no"], J_NUM: [], J_SEL: [],
    d, dateLocale: () => "en-US", document: { querySelector: () => null }, ask: async (q) => { asked.push(q.body); return false; },
    msg() {}, savedNote() {}, loadAll: async () => {}, repricedNote: () => "", officePricingErrorMessage: () => "",
    callPriceJob: async () => ({}), closeLinksOfDeletedJob() {}, offerToHideDeclined() {}, offerBalanceEmail() {}, offerScheduledEmail() {},
    db: { from: () => ({
      select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: { ...job, ...theirs }, error: null }) }) }),
      update: (patch) => { sent.push(patch); return { eq: () => ({ select: async () => ({ data: [{ id: 1, sync_id: "J1" }], error: null }) }) }; },
    }) },
  });
  $("j_locate_ticket_no").value = job.locate_ticket_no;
  for (const k of ["locate_dig_after", "locate_expires_at"]) $("j_" + k).value = page.localDayInput(job[k]);
  page.rememberJobSheetFill();
  for (const [k, v] of Object.entries(set)) $("j_" + k).value = v;
  await page.saveJob();
  return { sent, asked };
}

test("typed in the office: the number, and both days at midnight here, as the phone stores them", async () => {
  const { sent } = await save({ set: { locate_ticket_no: "T-9", locate_dig_after: "2027-03-04", locate_expires_at: "2027-03-28" } });
  assert.deepEqual(sent, [{ locate_ticket_no: "T-9",
    locate_dig_after: new Date(2027, 2, 4).toISOString(), locate_expires_at: new Date(2027, 2, 28).toISOString() }]);
});

test("a day left alone is not sent, a changed one is sent alone, a cleared one is cleared", async () => {
  const stored = { locate_ticket_no: "T-9", locate_dig_after: new Date(2027, 2, 4, 7, 30).toISOString(), locate_expires_at: new Date(2027, 2, 28).toISOString() };
  assert.deepEqual((await save({ stored })).sent, []);
  assert.deepEqual((await save({ stored, set: { locate_expires_at: "2027-04-02" } })).sent, [{ locate_expires_at: new Date(2027, 3, 2).toISOString() }]);
  assert.deepEqual((await save({ stored, set: { locate_dig_after: "" } })).sent, [{ locate_dig_after: null }]);
});

test("a day the crew changed meanwhile is shown as a day before it is written over", async () => {
  const w = await save({ set: { locate_expires_at: "2027-03-28" }, theirs: { locate_expires_at: new Date(2027, 3, 9).toISOString() } });
  assert.equal(w.asked.length, 1);
  assert.match(w.asked[0], /label of j_locate_expires_at: Apr 9, 2027/);
  assert.deepEqual(w.sent, []);
});

test("the sheet loads, fills and counts the three boxes", () => {
  const columns = src.match(/const JOB_COLUMNS = \[([\s\S]*?)\]/)[1];
  for (const k of ["locate_ticket_no", "locate_dig_after", "locate_expires_at"]) assert.ok(columns.includes(`'${k}'`), k);
  assert.match(src, /for \(const k of \['locate_dig_after', 'locate_expires_at'\]\) if \(\$\('j_' \+ k\)\) \$\('j_' \+ k\)\.value = localDayInput\(openJob\[k\]\);/);
  assert.match(src, /function jobSheetValues\(\)\{[^}]*'locate_dig_after', 'locate_expires_at'/);
  for (const k of ["locate_dig_after", "locate_expires_at"])
    assert.match(src, new RegExp(`<label data-t="\\w+" for="j_${k}">[^<]+</label><input id="j_${k}" type="date">`));
});

test("a declined job's old ticket is not an urgent alert", () => {
  assert.match(src, /d\(j\.locate_expires_at\) < new Date\(\) && !\['COMPLETED','DECLINED'\]\.includes\(j\.status\)/);
});

test("the words are there in all three languages", () => {
  const TL = loadTL();
  for (const k of ["jobLabelLocateTicket", "jobLabelLocateDigAfter", "jobLabelLocateExpires", "jobLabelLocateHint", "rd811Waiting", "rdDo811Wait", "rdWhy811From"]) {
    for (const lang of ["en", "es", "fr"]) assert.ok(TL[lang][k], lang + " " + k);
    assert.notEqual(TL.es[k], TL.en[k], k);
    assert.notEqual(TL.fr[k], TL.en[k], k);
  }
});
