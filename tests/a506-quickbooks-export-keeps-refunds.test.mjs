// The QuickBooks export dropped every refund without a word, so a refunded
// customer looked overpaid there. Runs the page's own export.
//
//   node --test --import ./scripts/sandbox/register.mjs tests/a506-quickbooks-export-keeps-refunds.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { load } from "./a27-pricelist-lib.mjs";

const DICT = {};
for (const l of ["en", "es", "fr"]) DICT[l] = (await import(`../website/js/i18n/${l}.mjs`)).default;

async function run(amounts, lang = "en") {
  const files = {}, said = [];
  const job = { id: 1, sync_id: "J1", customer_name: "Pat", status: "ACCEPTED", created_at: "2026-11-01T12:00:00Z" };
  const payments = amounts.map((amount, i) => ({ amount, job_sync_id: "J1", received_at: "2026-11-02T17:00:00Z", sync_id: `ref0000${i}-x` }));
  await load(["exportQuickBooks"], {
    jobs: [job], payments, loadWarnings: [], ensureFullPayments: async () => {}, owedAgainstOf: () => 1000, jobBySync: () => job,
    downloadCsv: (name, head, rows) => { files[name] = rows; }, msg: (_id, text) => said.push(text),
    tr: (k, ...a) => { let i = 0; return String(DICT[lang][k] ?? k).replace(/%s/g, () => a[i++]); },
  }).exportQuickBooks();
  return { files, said: said.at(-1) };
}

test("refunds get their own file, as positive amounts, and payments are unchanged", async () => {
  const { files } = await run([500, -380, 20.5]);
  assert.deepEqual(files["quickbooks-payments.csv"].map((r) => r.slice(0, 1).concat(r.slice(2))),
    [["Pat", "500.00", "ref00000"], ["Pat", "20.50", "ref00002"]]);
  assert.deepEqual(files["quickbooks-refunds.csv"].map((r) => r.slice(0, 1).concat(r.slice(2))), [["Pat", "380.00", "ref00001"]]);
});

test("the office is told, in every language, and only when there is one", async () => {
  for (const lang of ["en", "es", "fr"]) {
    const withOne = await run([500, -380], lang);
    assert.ok(withOne.said.startsWith(DICT[lang].jobsQboDoneMsg));
    assert.match(withOne.said, /\(1 .*quickbooks-refunds\.csv/);
    const none = await run([500], lang);
    assert.equal(none.said, DICT[lang].jobsQboDoneMsg);
    assert.equal("quickbooks-refunds.csv" in none.files, false);
  }
});
