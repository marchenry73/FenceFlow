// Where the office keeps things in Settings: taking money FROM customers is
// under Payments, not under the subscription this company pays FenceFlowApp.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const page = readFileSync(join(ROOT, "website", "dashboard.html"), "utf8").replace(/\r\n/g, "\n");
const at = (s) => { const i = page.indexOf(s); assert.ok(i > 0, "not on the page: " + s); return i; };
const settings = at('<div id="tab-settings"'), billing = at('<div id="tab-billing"');

test("the card processor and the payment requests are in Settings, under Payments", () => {
  const panel = at('<div class="panel" data-set="pay" id="cardPayPanel">');
  for (const id of ["processorBox", "processorChoices", "processorMsg", "payRows", "payEmpty", "payReadNote"]) {
    assert.equal(page.split(`id="${id}"`).length - 1, 1, id + " must exist once");
    const i = at(`id="${id}"`);
    assert.ok(i > panel && i > settings && i < billing, id + " is not in the Payments group");
  }
});

test("coming back from Stripe or Square lands where the answer is shown", () => {
  const fn = page.slice(at("function settleAfterSquare(){"), at("async function settleAfterCheckout(){"));
  assert.match(fn, /switchTab\('settings'\); setSettingsSub\('pay'\);/);
});

test("opening Settings reads the payment requests again", () => {
  assert.match(page, /if\(name==='settings'\) loadJobPayments\(\)/);
});

test("Billing still says where it went: the payment server sends people there", () => {
  assert.ok(at('id="billToPayments"') > billing);
  assert.match(page, /\$\('billToPayments'\)\?\.addEventListener\('click', \(\) => \{ switchTab\('settings'\); setSettingsSub\('pay'\); \}\)/);
  const server = readFileSync(join(ROOT, "supabase/functions/create-payment-link/index.ts"), "utf8");
  assert.match(server, /from the Billing tab/, "nothing points at Billing any more: the signpost can go");
});

test("your own business details come before the get-a-quote page", () => {
  assert.ok(at('data-t="settingsFormHead"') < at('data-t="leadPageHead"'));
});

test("switching the price range off hides the prices and never the Save button", () => {
  const rule = page.match(/#leadRangePanel:has\(#lr_on:not\(:checked\)\) :is\(([^)]*)\)\{display:none\}/);
  assert.ok(rule, "the prices are on screen for something switched off");
  assert.doesNotMatch(rule[1], /saveLeadRange|btn/);
});
