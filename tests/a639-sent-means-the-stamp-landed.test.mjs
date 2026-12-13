// Row security answers a refused update with no rows and no error. After a quote
// was emailed, or its link copied, that read as saved: the job said "Sent" while
// the database still had it unsent, so no follow-up ever went and the quote's
// 30 days never began. Runs the page's own code.
import { test } from "node:test";
import assert from "node:assert/strict";
import { load, src } from "./a27-pricelist-lib.mjs";

function afterEmail(answer) {
  const job = { id: 1, sync_id: "J", email: "a@x.com", status: "ACCEPTED", quote_sent_at: null };
  const said = [];
  const q = { update: () => q, eq: () => q, select: async () => answer, then: (f) => f({ error: answer.error }) };
  return load(["markQuoteSentAfterEmail"], {
    jobs: [job], openJob: job, db: { from: () => q }, parseAddressList: (s) => ({ ok: s.split(",") }),
    msg: (id, t) => said.push(t), tr: (k) => k, renderQuoteBlock: () => {}, markSentUnlessAgreed: async () => ({}),
  }).markQuoteSentAfterEmail("J", ["a@x.com"]).then(() => ({ job, said }));
}

test("an emailed quote is shown as sent only once the job says so", async () => {
  const ok = await afterEmail({ data: [{ id: 1 }], error: null });
  assert.ok(ok.job.quote_sent_at);
  assert.deepEqual(ok.said, []);
  for (const a of [{ data: [], error: null }, { data: null, error: { message: "x" } }]) {
    const no = await afterEmail(a);
    assert.equal(no.job.quote_sent_at, null);
    assert.deepEqual(no.said, ["quoteSentStampFailed"]);
  }
});

test("so is a copied link", () => {
  const page = src.replace(/\r\n/g, "\n");
  const at = page.indexOf("const job=openJob, sentAt=");
  const body = page.slice(at, at + 420);
  assert.match(body, /\.eq\('id',job\.id\)\.select\('id'\);\n\s*if\(error \|\| !wrote\?\.length\) return msg\('jobMsg',tr\('quoteLinkStampFailed'\)/);
  assert.ok(body.indexOf("wrote?.length") < body.indexOf("job.quote_sent_at=sentAt"));
});
