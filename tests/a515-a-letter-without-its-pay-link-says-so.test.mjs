// The office's quote and "your fence is finished" letters carry a payment link.
// When one could not be made the letter opened without it and said nothing, so
// it was sent in the belief that the customer could pay.
//
// Runs the page's own code against a fake payment function. No network.
import { test } from "node:test";
import assert from "node:assert/strict";
import { load } from "./a27-pricelist-lib.mjs";

const DICT = {};
for (const l of ["en", "es", "fr"]) DICT[l] = (await import(`../website/js/i18n/${l}.mjs`)).default;
const PAY = "https://buy.stripe.com/test_1";
const JOB = { id: "1", sync_id: "J", customer_name: "Pat TESTONLY", address: "1 Test Lane", quote_token: "T" };

async function letter(which, answer, { lang = "en", noSender = false, job = {}, perm = true } = {}) {
  const tr = (k, ...a) => { let i = 0; return String(DICT[lang][k] ?? k).replace(/%s/g, () => a[i++]); };
  const els = {}, asked = [];
  const $ = (id) => (els[id] ??= { value: "", style: {}, className: "", textContent: "", classList: { add() {}, remove() {} }, focus() {}, setSelectionRange() {} });
  const msg = (id, text, kind) => { $(id).textContent = text; $(id).className = "msg " + kind; };
  const j = { ...JOB, ...job };
  const p = load(["letterPayLink", "jobQuoteMailCompose", "jobBalanceMailCompose", "openCompose", "composeSnapshot"], {
    $, tr, msg, LANG: lang, openJob: j, canUseMail: true, SUPA_URL: "https://fn.test", profile: { role: "OWNER" }, console: { error() {} },
    db: { auth: { getSession: async () => ({ data: { session: { access_token: "t" } } }) } },
    fetch: async (url, init) => { asked.push(JSON.parse(init.body)); return answer(); },
    hasPerm: () => perm, quoteSendBlock: () => "", jobMailTo: () => ["pat@example.org"], quoteLinkFor: () => "https://q.test/T",
    quoteSendCompanyFacts: async () => ({ companyName: "TESTONLY Fence", companyPhone: "" }),
    quoteSendRefusal: () => "", jobEmailRefusal: () => "", QUOTE_REFUSAL_REASON: {}, JOB_EMAIL_REFUSAL_REASON: {},
    contractTotalOf: () => 5000, nextRequestAmountOf: () => 4000, nextRequestLabelOf: () => "balance", balanceOf: () => 4000, dateLocale: () => "en-US",
    buildQuoteSendEmail: (d) => ({ subject: "Quote", text: "QUOTE " + (d.payUrl || "no link") }),
    buildJobEmail: () => ({ subject: "Done", text: "DONE" }), QUOTE_SEND_WORDS: { en: { payHere: (u) => "Pay " + u } },
    loadMailStatus: async () => {}, loadMailTemplates() {}, loadMailPeople() {}, setT() {}, renderComposeFiles() {}, renderComposeJob() {}, setTimeout() {},
    renderComposeFrom: () => { if (noSender) msg("mc_msg", "NO SENDER", "info"); },
  }, "let mailCompose = null;");
  await (which === "quote" ? p.jobQuoteMailCompose() : p.jobBalanceMailCompose(j, 5000, 4000));
  return { asked, body: $("mc_body").value, said: $("mc_msg").textContent, shown: $("mc_msg").className };
}
const reply = (status, b) => () => new Response(JSON.stringify(b), { status });

for (const which of ["quote", "balance"]) {
  test(`${which} letter: the link goes in, and nothing is said`, async () => {
    const w = await letter(which, reply(200, { url: PAY }));
    assert.ok(w.body.includes(PAY), w.body);
    assert.equal(w.said, "");
    assert.deepEqual([w.asked.length, w.asked[0].amountCents, w.asked[0].kind, w.asked[0].jobSyncId], [1, 400000, "balance", "J"]);
  });

  test(`${which} letter: refused, it opens without the link and gives the server's reason`, async () => {
    for (const lang of ["en", "es", "fr"]) {
      const w = await letter(which, reply(409, { error: "Reconnect Square from the Billing tab." }), { lang });
      assert.ok(w.body && !w.body.includes(PAY));
      assert.equal(w.said, DICT[lang].mailNoPayLinkWhy.replace("%s", "Reconnect Square from the Billing tab."));
      assert.equal(w.shown, "msg info");
      assert.ok(!w.body.includes("Reconnect"), "his notice must not reach the customer");
    }
  });

  test(`${which} letter: no answer, a broken answer or an empty one still says the link is missing`, async () => {
    const bad = [() => { throw new TypeError("Failed to fetch"); }, () => new Response("<html>", { status: 502 }), reply(200, {}), reply(200, null)];
    for (const answer of bad) {
      const w = await letter(which, answer);
      assert.ok(w.body, "the letter must open");
      assert.equal(w.said, DICT.en.mailNoPayLink);
    }
  });

  test(`${which} letter: silent where it would only nag, and never over a worse problem`, async () => {
    assert.equal((await letter(which, reply(403, { code: "card_not_on_this_plan", error: "Upgrade" }))).said, "");
    const notAllowed = await letter(which, reply(200, { url: PAY }), { perm: false });
    assert.deepEqual([notAllowed.said, notAllowed.asked], ["", []]);
    assert.equal((await letter(which, reply(500, {}), { noSender: true })).said, "NO SENDER");
  });
}

test("a cancelled job's quote asks for no link and says nothing about one", async () => {
  const w = await letter("quote", reply(200, { url: PAY }), { job: { cancelled_at: "2026-12-01" } });
  assert.deepEqual([w.asked, w.said], [[], ""]);
});

test("the notice is written in each language", () => {
  for (const k of ["mailNoPayLink", "mailNoPayLinkWhy"]) assert.equal(new Set(["en", "es", "fr"].map((l) => DICT[l][k])).size, 3, k);
});
