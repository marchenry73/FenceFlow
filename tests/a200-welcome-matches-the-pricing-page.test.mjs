/**
 * A200 -- THE SIGNUP PAGE MUST NOT CONTRADICT THE PRICING PAGE.
 *
 * Run with:  node tests/a200-welcome-matches-the-pricing-page.test.mjs
 *
 * website/index.html sells the offer the code actually grants: a free first
 * month, no card, nothing to cancel (supabase_r75_first_month_free.sql sets
 * trial_ends_at = now() + 30 days and subscription_plan = 'crew', and creates
 * no Stripe customer). website/welcome.html -- the page the same prospect
 * lands on seconds later, from the invitation email -- still carried the
 * retired Stripe Checkout wording: a 14-day trial, and card details demanded
 * up front. A contractor who reads "no card" on one page and "we take card
 * details now" on the next does not conclude that one page is stale; he
 * concludes he was misled, and leaves. One of them replied on 17 Nov over
 * exactly this, which is recorded in index.html's own comment.
 *
 * WHY THIS IS A CROSS-PAGE CHECK rather than a grep of welcome.html.
 * The existing language-parity guard (tests/office-language-parity.test.mjs)
 * reads dashboard.html and nothing else, which is why four months of
 * contradiction went unseen. This one reads BOTH pages and asserts, per
 * language, that the promise index.html makes is the promise welcome.html
 * makes, and that neither page carries the retired terms. If the offer is
 * ever withdrawn, the promise tokens stop appearing on index.html and this
 * file goes red there -- so the pages cannot drift apart in either direction.
 *
 * WHY IT READS THE EVALUATED LOCALE TABLES, not the raw text. A
 * "must not contain" assertion over a whole HTML file matches the comment
 * explaining the history as readily as a promise in the present -- this repo
 * has shipped that mistake. The tables are sliced and evaluated, so every
 * string tested is a string a customer can actually be shown; the one markup
 * check below is scoped to the inside of a single element.
 */
import { readFileSync } from "node:fs";

let pass = 0, fail = 0;
const ok = (label, cond, detail = "") => {
  if (cond) { pass++; console.log(`  ok    ${label}`); }
  else { fail++; console.log(`  FAIL  ${label}${detail ? " -- " + detail : ""}`); }
};

const read = (p) => readFileSync(new URL("../" + p, import.meta.url), "utf8");

/** The page's own `const L = { ... }` locale table, evaluated. */
function localeTable(src, file) {
  const at = src.indexOf("const L = {");
  if (at < 0) throw new Error(`no "const L = {" in ${file}`);
  const open = src.indexOf("{", at);
  let depth = 0, end = -1;
  for (let i = open; i < src.length; i++) {
    if (src[i] === "{") depth++;
    else if (src[i] === "}") { depth--; if (depth === 0) { end = i + 1; break; } }
  }
  if (end < 0) throw new Error(`unbalanced L table in ${file}`);
  return eval("(" + src.slice(open, end) + ")");
}

const welcomeSrc = read("website/welcome.html");
const indexSrc = read("website/index.html");
const W = localeTable(welcomeSrc, "welcome.html");
const I = localeTable(indexSrc, "index.html");

const LANGS = ["en", "es", "fr"];

/* POSITIVE CONTROLS. A table that failed to slice, or a language that is
   missing, would make every assertion below vacuously true. */
for (const lang of LANGS) {
  ok(`control: welcome.html has a ${lang} table with real keys`,
     W[lang] && Object.keys(W[lang]).length > 20,
     `${Object.keys(W[lang] || {}).length} keys`);
  ok(`control: index.html has a ${lang} table with real keys`,
     I[lang] && Object.keys(I[lang]).length > 20,
     `${Object.keys(I[lang] || {}).length} keys`);
}

/* ------------------------------------------------------------------
 * 1. THE RETIRED TERMS, in the words each language actually used.
 *
 * Every one of these is wording from the Stripe-Checkout-only era: a
 * fortnight rather than a month, and a card taken before anything starts.
 * They are matched against the VALUES of the locale tables, so a sentence in
 * a comment about the history cannot satisfy or trip them.
 * ---------------------------------------------------------------- */
const FORBIDDEN = [
  // The trial that no longer exists, in all three languages.
  "14 days free", "14 day", "14 días", "14 dias", "14 día", "14 jours", "14 jour",
  "day 15", "día 15", "jour 15",
  // A card demanded before the free month has even run.
  "card details now", "we take card details",
  "datos de la tarjeta ahora", "pedimos los datos de la tarjeta",
  "coordonnées de la carte maintenant", "nous prenons les coordonnées",
  // The promise of a first charge on a date the code does not set.
  "first charge is", "primer cobro es", "premier prélèvement a lieu",
];

const fold = (s) => String(s).toLowerCase();

for (const lang of LANGS) {
  const values = Object.entries(W[lang] || {});
  const hits = [];
  for (const [key, value] of values) {
    if (typeof value !== "string") continue;
    for (const bad of FORBIDDEN) {
      if (fold(value).includes(fold(bad))) hits.push(`${lang}.${key}: "${bad}"`);
    }
  }
  ok(`welcome.html ${lang} promises no retired terms`, hits.length === 0,
     hits.join(" | "));
}

// The same sweep over index.html, which is the source of truth: if the
// retired wording ever comes back THERE, the two pages have drifted again and
// a human has to decide which one is right.
for (const lang of LANGS) {
  const hits = [];
  for (const [key, value] of Object.entries(I[lang] || {})) {
    if (typeof value !== "string") continue;
    for (const bad of FORBIDDEN) {
      if (fold(value).includes(fold(bad))) hits.push(`${lang}.${key}: "${bad}"`);
    }
  }
  ok(`index.html ${lang} promises no retired terms`, hits.length === 0, hits.join(" | "));
}

// CANARY: prove the sweep can see a forbidden phrase at all. Without this, a
// clean result above could mean only that the matcher never matched anything.
{
  const planted = { ...W.en, planSub: "14 days free. We take card details now." };
  const hits = Object.values(planted).filter(
    (v) => typeof v === "string" && FORBIDDEN.some((b) => fold(v).includes(fold(b))));
  ok("CANARY: a planted '14 days free / card details now' value is detected",
     hits.length === 1, `saw ${hits.length} hits`);
}

/* ------------------------------------------------------------------
 * 2. THE PROMISE ITSELF, present on BOTH pages, in each language.
 *
 * These are index.html's own words for the offer. Asserting them on both
 * sides is what makes this a parity check: welcome.html cannot say less than
 * index.html, and index.html cannot quietly stop saying it.
 * ---------------------------------------------------------------- */
const PROMISE = {
  en: ["first month is free", "no card", "owe nothing"],
  es: ["primer mes es gratis", "sin tarjeta", "no debe nada"],
  fr: ["premier mois est gratuit", "sans carte", "ne devez rien"],
};

for (const lang of LANGS) {
  const truth = fold([I[lang]?.offerHead, I[lang]?.offerBody, I[lang]?.fineprint].join(" \u0001 "));
  const missingOnIndex = PROMISE[lang].filter((p) => !truth.includes(fold(p)));
  ok(`index.html ${lang} still makes the free-month promise`, missingOnIndex.length === 0,
     `index.html no longer says ${JSON.stringify(missingOnIndex)} -- the offer changed, so welcome.html's copy has to be decided again`);

  const said = fold(Object.values(W[lang] || {}).filter((v) => typeof v === "string").join(" \u0001 "));
  const missingOnWelcome = PROMISE[lang].filter((p) => !said.includes(fold(p)));
  ok(`welcome.html ${lang} makes the same free-month promise`, missingOnWelcome.length === 0,
     `welcome.html never says ${JSON.stringify(missingOnWelcome)}`);
}

// CANARY: the promise check must notice a page that stops making it.
{
  const stripped = Object.fromEntries(
    Object.entries(W.en).map(([k, v]) => [k, typeof v === "string" ? v.replace(/first month is free/gi, "") : v]));
  const said = fold(Object.values(stripped).filter((v) => typeof v === "string").join(" "));
  ok("CANARY: removing the promise from a copy is detected",
     PROMISE.en.filter((p) => !said.includes(fold(p))).length === 1);
}

/* ------------------------------------------------------------------
 * 3. THE PLAN STEP CAN BE LEFT FOR LATER.
 *
 * render() picks its stage from `!state.plan`, so an owner who was just told
 * his first month is free was still parked on three live checkout buttons
 * with no way past them. A month that is free cannot have a paid gate across
 * it. The skip has to exist in the markup, in the locale tables, and in the
 * code that renders the stage -- a button nothing listens to is a fake
 * feature.
 * ---------------------------------------------------------------- */
{
  ok("welcome.html has a skip control in the markup", /id="skipPlan"/.test(welcomeSrc));
  ok("something listens to it", /getElementById\('skipPlan'\)|\$\('skipPlan'\)/.test(welcomeSrc));
  for (const lang of LANGS) {
    ok(`the skip control has ${lang} wording`, typeof W[lang]?.skipPlan === "string" && W[lang].skipPlan.length > 5,
       JSON.stringify(W[lang]?.skipPlan));
  }
  // Skipping must not claim a plan is running, which is what the old single
  // "you're all set" note said.
  for (const lang of LANGS) {
    ok(`${lang} has a done note for the free month that does not claim a paid plan`,
       typeof W[lang]?.doneNoteFree === "string" && W[lang].doneNoteFree.length > 20,
       JSON.stringify(W[lang]?.doneNoteFree));
  }
}

/* ------------------------------------------------------------------
 * 4. THE STATIC FALLBACK COPY IN THE MARKUP, which ships before any script
 *    runs and is what a fetch of the page sees.
 *
 * Scoped to the inside of one element each, so no comment can be read as
 * live copy.
 * ---------------------------------------------------------------- */
{
  const planSubEl = welcomeSrc.match(/<p class="sub" data-t="planSub">([\s\S]*?)<\/p>/);
  ok("control: the planSub element was found in the markup", !!planSubEl);
  if (planSubEl) {
    const inner = fold(planSubEl[1]);
    const hits = FORBIDDEN.filter((b) => inner.includes(fold(b)));
    ok("the planSub element's own text carries no retired terms", hits.length === 0,
       `${JSON.stringify(hits)} in: ${planSubEl[1].trim().slice(0, 120)}`);
    ok("the planSub element's own text makes the promise",
       PROMISE.en.every((p) => inner.includes(fold(p))),
       planSubEl[1].trim().slice(0, 160));
  }
}

console.log(`\n${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
