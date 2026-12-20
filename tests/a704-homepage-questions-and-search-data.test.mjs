// a704 -- the homepage answers the questions asked before signing up, and
// tells search engines what the product is and what it costs.
//
// WHY. The owner's ideas list (homepage 8) asked for structured data and an
// FAQ. The page had neither: no ld+json at all, and the answers to "do I need
// a card", "does it run on an iPhone", "can my crew see my prices" were spread
// over tiles and fine print a contractor on a phone scrolls past.
//
// What is held here:
//   - the SoftwareApplication data names the same three plans at the same
//     monthly prices as the cards in #pricing (a price changed on one and not
//     the other goes red, rather than a search result quoting an old price);
//   - the FAQPage data is the English table word for word, and so is the
//     static markup a crawler or a reader with script off sees;
//   - every question and answer exists in en, es and fr, and es/fr are
//     really translated;
//   - each question is a <details>/<summary> row at least 44px high, reached
//     from the footer.
//
//   node --test tests/a704-homepage-questions-and-search-data.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";
import vm from "node:vm";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const page = readFileSync(resolve(ROOT, "website", "index.html"), "utf8");
const markup = page.replace(/<!--[\s\S]*?-->/g, " ");

function ldBlock(id) {
  const m = markup.match(new RegExp(`<script type="application/ld\\+json" id="${id}">([\\s\\S]*?)</script>`));
  assert.ok(m, `ld+json block #${id} is on the page`);
  return JSON.parse(m[1]);
}

// The page's own language table, run as the page runs it.
function langTable() {
  const start = page.indexOf("const L = {");
  const end = page.indexOf("\n};\n", start);
  assert.ok(start > 0 && end > start, "the L table is found");
  return vm.runInNewContext("(" + page.slice(start + "const L = ".length, end + 2) + ")");
}
const L = langTable();
const QUESTIONS = [1, 2, 3, 4, 5, 6, 7];

const decode = (s) => s.replace(/&mdash;/g, "—").replace(/&amp;/g, "&").replace(/\s+/g, " ").trim();

function priceCards() {
  const start = markup.indexOf('<section id="pricing">');
  const section = markup.slice(start, markup.indexOf("</section>", start));
  return [...section.matchAll(/<h3>([^<]+)<\/h3>[\s\S]*?<div class="amount">\$(\d+)</g)]
    .map((m) => ({ name: m[1].trim(), price: Number(m[2]) }));
}

test("the product data names the three plans at the cards' monthly prices", () => {
  const app = ldBlock("ldApp");
  assert.equal(app["@type"], "SoftwareApplication");
  assert.equal(app.name, "FenceFlowApp");
  assert.equal(app.url, "https://fenceflowapp.com/");
  const cards = priceCards();
  assert.equal(cards.length, 3, "three price cards read");
  const offers = app.offers.map((o) => ({ name: o.name, price: Number(o.price) }));
  assert.deepEqual(offers, cards);
  for (const o of app.offers) {
    assert.equal(o.priceCurrency, "USD");
    assert.equal(o.priceSpecification.unitCode, "MON", `${o.name} is a monthly price`);
    assert.equal(Number(o.priceSpecification.price), Number(o.price), `${o.name}: one price, not two`);
  }
  // Names no store listing the page cannot back (a242 9g/9h).
  assert.doesNotMatch(JSON.stringify(app), /App Store|Google Play|iOS|iPhone/i);
});

test("the question data is the English table word for word, in the page's order", () => {
  const faq = ldBlock("ldFaq");
  assert.equal(faq["@type"], "FAQPage");
  assert.deepEqual(
    faq.mainEntity.map((q) => [q.name, q.acceptedAnswer.text]),
    QUESTIONS.map((n) => [L.en[`faqQ${n}`], L.en[`faqA${n}`]]),
  );
});

test("the static markup a crawler reads says what the English table says", () => {
  for (const key of ["faqHead", "faqSub", "navFaq", ...QUESTIONS.flatMap((n) => [`faqQ${n}`, `faqA${n}`])]) {
    const m = markup.match(new RegExp(`data-t="${key}">([^<]*)<`));
    assert.ok(m, `${key} is in the markup`);
    assert.equal(decode(m[1]), L.en[key], `${key}: markup and table agree`);
  }
});

test("every question and answer is there in es and fr, and translated", () => {
  const keys = ["navFaq", "faqHead", "faqSub", ...QUESTIONS.flatMap((n) => [`faqQ${n}`, `faqA${n}`])];
  for (const lang of ["en", "es", "fr"]) {
    for (const k of keys) assert.ok((L[lang][k] || "").trim(), `${lang}.${k} is there`);
  }
  for (const lang of ["es", "fr"]) {
    for (const k of keys.filter((k) => k !== "navFaq")) {
      assert.notEqual(L[lang][k], L.en[k], `${lang}.${k} is not the English left in place`);
    }
    // The support address is the one in the footer, in every language.
    assert.match(L[lang].faqSub, /support@fenceflowapp\.com/);
  }
  assert.match(markup, /href="mailto:support@fenceflowapp\.com"/, "the address in the answers is the footer's");
});

test("the answers repeat the page's facts, never a new promise", () => {
  for (const lang of ["en", "es", "fr"]) {
    const t = L[lang];
    // Which phone: the answer agrees with the pricing section's platform line.
    assert.match(t.faqA3, /Android/);
    assert.match(t.pricingPlatform, /Android/);
    // The free month is the offer's plan (Crew), as offerBody says.
    assert.match(t.offerBody, /Crew/);
    assert.match(t.faqA1, /Crew/);
    // The price per company line names the three plans the cards name.
    for (const plan of ["Solo", "Crew", "Pro"]) assert.match(t.faqA4, new RegExp(plan));
    // No store listing, no retired offer.
    assert.doesNotMatch(QUESTIONS.map((n) => t[`faqA${n}`]).join(" "), /App Store|Google Play|14[-\s]day|14 d[ií]as|14 jours/i);
  }
  // Card payments are a Crew line on the cards; the answer must not give them to Solo.
  assert.match(markup, /data-t="liCrew7">Card payments by link</);
  assert.doesNotMatch(markup, /data-t="liSolo\d">[^<]*[Cc]ard payments/);
  assert.match(L.en.faqA7, /Crew and Pro/);
});

test("each question is a details row a thumb can hit, reached from the footer", () => {
  const section = markup.slice(markup.indexOf('<section class="paper" id="faq">'));
  const faq = section.slice(0, section.indexOf("</section>"));
  assert.equal((faq.match(/<details>/g) || []).length, QUESTIONS.length);
  assert.equal((faq.match(/<summary data-t="faqQ\d">/g) || []).length, QUESTIONS.length);
  const css = page.slice(page.indexOf("<style>"), page.indexOf("</style>")).replace(/\/\*[\s\S]*?\*\//g, "");
  const rule = css.match(/\.faq summary\{([^}]*)\}/);
  assert.ok(rule, ".faq summary rule found");
  const minH = Number((rule[1].match(/min-height:(\d+)px/) || [])[1]);
  assert.ok(minH >= 44, `question row min-height ${minH}px`);
  assert.match(css, /\.faq summary:focus-visible\{[^}]*outline:/, "a keyboard focus ring");
  assert.match(markup, /<footer>[\s\S]*<a href="#faq" data-t="navFaq">/, "a footer link to the questions");
});

test("CANARY: the checks above can fail", () => {
  // A card price that drifted from the data is caught by the same reader.
  const drifted = markup.replace('<div class="amount">$199<', '<div class="amount">$219<');
  const start = drifted.indexOf('<section id="pricing">');
  const section = drifted.slice(start, drifted.indexOf("</section>", start));
  const prices = [...section.matchAll(/<div class="amount">\$(\d+)</g)].map((m) => Number(m[1]));
  assert.notDeepEqual(prices, ldBlock("ldApp").offers.map((o) => Number(o.price)));
  // decode() does not paper over a real word change.
  assert.notEqual(decode("It stays yours &amp; stays put."), L.en.faqA2);
});
