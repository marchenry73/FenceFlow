// a791 -- THE FREE MONTH COUNTS DOWN.
//
// A company that signs itself up is 'pending' with 30 free days (r75), but
// my_service_status counted trial_days_left for 'trialing' only, so the
// office banner "Your free month ends in N days", the phone's banner and the
// blocked screen's "your free month has ended" never showed: the month ended
// on day 30 with no warning. Billing said only "No plan yet".
//
// Three halves: r138 (NOT APPLIED) adds the 'pending' arm by an anchored
// edit of the live body, checked here against the repo's copy of that body;
// the office's Billing line names the date; the phone asks TrialNotice
// (TrialNoticeTest runs its rule) and no longer asks for 'trialing' only.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import en from "../website/js/i18n/en.mjs";
import es from "../website/js/i18n/es.mjs";
import fr from "../website/js/i18n/fr.mjs";

const read = (p) => readFileSync(new URL("../" + p, import.meta.url), "utf8").replace(/\r\n/g, "\n");
const R138 = read("supabase_r138_the_free_month_counts_down.sql");
const BODY = read("supabase_plan_starts_patch.sql"); // the last whole my_service_status in the repo (fingerprint's 10 columns)
const page = read("website/dashboard.html");
const MAIN = read("app/src/main/java/com/fenceestimator/app/MainActivity.kt");

// ---------------------------------------------------------------- r138 ----
const anchor = R138.match(/anchor := \$re\$([\s\S]*?)\$re\$;/)[1];
const replacement = R138.match(/regexp_replace\(d, anchor, \$rep\$([\s\S]*?)\$rep\$\)/)[1];
const myServiceStatus = BODY.slice(BODY.indexOf("create function public.my_service_status()"), BODY.indexOf("revoke execute on function public.my_service_status()"));

test("r138 is marked NOT APPLIED and edits the live body in place (no re-create, same return type)", () => {
  assert.match(R138, /NOT APPLIED/);
  assert.doesNotMatch(R138, /create (or replace )?function/i);
  assert.doesNotMatch(R138, /drop function/i);
  assert.match(R138, /if n <> 1 then\s+raise exception/);
  assert.match(R138, /position\('r138_free_month' in d\) = 0/, "a second run changes nothing");
});

test("r138's anchor finds the 'trialing' arm exactly once in the repo's body, and the result counts a pending month", () => {
  const re = new RegExp(anchor, "g");
  assert.equal((myServiceStatus.match(re) || []).length, 1);
  const after = myServiceStatus.replace(new RegExp(anchor), replacement.replace(/\\1/g, "$$1"));
  const col = after.slice(after.indexOf("case\n            when c.subscription_status = 'trialing'"), after.indexOf("end as trial_days_left"));
  assert.match(col, /when c\.subscription_status = 'trialing'[\s\S]*then ceil[\s\S]*when c\.subscription_status = 'pending' and c\.stripe_subscription_id is null[\s\S]*then greatest\(0, ceil/);
  // Before r138 that column has no pending arm: the fault itself.
  assert.doesNotMatch(myServiceStatus, /subscription_status = 'pending'/);
  // The rest of the body is unchanged.
  assert.equal(after.replace(/\n\s*\/\* r138_free_month[\s\S]*?::int\)/, ""), myServiceStatus);
});

test("r138's self-check looks for what the body must keep", () => {
  for (const kept of ["company_allowed(c.id)", "c.stripe_subscription_id is not null", "auth.uid()"]) {
    assert.ok(R138.includes(`position('${kept}' in s) = 0`), kept);
    assert.ok(myServiceStatus.includes(kept), `the body has ${kept}`);
  }
});

// ------------------------------------------------------- office Billing ----
const grab = (head) => {
  const at = page.indexOf(head);
  assert.ok(at >= 0, `landmark gone: ${head}`);
  return page.slice(at, page.indexOf("\n}\n", at) + 2);
};
const RENDER = grab("function renderBilling(){");
const PENDING_ARM = /\n\s*\/\/ A company that signed itself up[\s\S]*?tr\('billPickPlanSuffix'\) :/;

function billing(row, lang = en, src = RENDER) {
  const els = {};
  const $ = (id) => (els[id] ??= { textContent: "", innerHTML: "", style: {} });
  const tr = (k, ...a) => { assert.ok(k in lang, `no such key: ${k}`); let i = 0; return lang[k].replace(/%s/g, () => a[i++]); };
  const fn = new Function("$", "tr", "billingAnswer", "d", "dateLocale", "PLANS", "esc", "uiIcon", "paintPlanEnd", "startCheckout", "document",
    src + "\nreturn renderBilling;")(
    $, tr, { data: [row], error: null }, (s) => (s ? new Date(s) : null), () => "en-US", [], String, () => "", () => {}, () => {},
    { querySelectorAll: () => [] });
  fn();
  return els.billState.textContent;
}
const DAY = 86_400_000;
const soon = new Date(Date.now() + 12 * DAY).toISOString();
const gone = new Date(Date.now() - 2 * DAY).toISOString();
const shown = (iso) => new Date(iso).toLocaleDateString("en-US");

test("Billing: a pending company in its free month is told the date it ends (red before: 'No plan yet')", () => {
  const row = { subscription_status: "pending", subscription_plan: "crew", trial_ends_at: soon, has_subscription: false };
  const line = billing(row);
  assert.equal(line, en.billFreeTrialWord + en.billUntilSuffix.replace("%s", shown(soon)) + en.billPickPlanSuffix);
  assert.doesNotMatch(line, /crew/i, "the free month's tier is not named as a plan picked");
  assert.equal(billing(row, en, RENDER.replace(PENDING_ARM, "")), en.billNoPlanYetMsg, "as it was");
  for (const lang of [es, fr]) assert.ok(billing(row, lang).startsWith(lang.billFreeTrialWord));
});

test("Billing: an ended month, no date, or a plan already picked keep their old lines", () => {
  assert.equal(billing({ subscription_status: "pending", trial_ends_at: gone }), en.billNoPlanYetMsg);
  assert.equal(billing({ subscription_status: "pending", trial_ends_at: null }), en.billNoPlanYetMsg);
  assert.equal(billing({ subscription_status: "pending", trial_ends_at: soon, has_subscription: true }), en.billNoPlanYetMsg);
  assert.equal(billing({ subscription_status: "canceled", trial_ends_at: soon }), en.billCanceledMsg);
});

// ------------------------------------------------------------- phone ----
test("the phone's banner asks TrialNotice, not for 'trialing' only, and says nothing in hard-coded English", () => {
  assert.match(MAIN, /TrialNotice\.of\(svc\)/);
  assert.match(MAIN, /TrialNotice\.Kind\.FREE_TIME_ENDS/);
  assert.doesNotMatch(MAIN, /svc\?\.subscriptionStatus == "trialing"/);
  assert.doesNotMatch(MAIN, /"Your trial ends (today|in \$)|"Your \$plan plan starts/);
  const KEYS = ["trial_your_plan", "trial_your_plan_named", "trial_plan_starts_today", "trial_plan_starts_tomorrow", "trial_plan_starts_in",
    "trial_free_month_today", "trial_free_month_tomorrow", "trial_free_month_in", "trial_free_month_pick"];
  for (const dir of ["values", "values-es", "values-fr"]) {
    const xml = read(`app/src/main/res/${dir}/strings.xml`);
    for (const k of KEYS) assert.match(xml, new RegExp(`<string name="${k}">[^<]+</string>`), `${dir}: ${k}`);
  }
  const rule = read("app/src/main/java/com/fenceestimator/app/cloud/TrialNotice.kt");
  assert.match(rule, /setOf\("trialing", "pending"\)/);
});
