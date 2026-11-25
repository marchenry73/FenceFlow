/**
 * A PHONE MUST BE ABLE TO REACH PRICING FROM THE HEADER.
 *
 * Found by opening fenceflowapp.com at 375px in a real browser, not by
 * reading the source. The header's media query hid every section link:
 *
 *     @media (max-width:620px){
 *       nav a:not(.btn-line):not([data-lang]){display:none}
 *     }
 *
 * and there is NO menu button to put them behind. So on a phone -- which is
 * most visitors -- the header had no navigation at all, and the one link that
 * converts was in the DOM and painted nothing. `find` resolved it; the screen
 * did not show it.
 *
 * "What it does" and "How a job runs" can go; they are a scroll away.
 * Pricing cannot: a contractor deciding whether to care about this product
 * looks for the price, and on a phone he had no way to ask for it.
 *
 * WHY THIS IS A STATIC TEST AND WHAT THAT COSTS
 * ---------------------------------------------
 * It reads the stylesheet and the markup. It CANNOT see the page, so it
 * cannot catch the thing that went wrong on the first attempt at this fix:
 * keeping Pricing made the header 90px tall, stacked EN/ES/FR down the side
 * and wrapped "Sign in" onto two lines. That measured as "Pricing is
 * visible" and looked broken. A screenshot caught it; this file would not
 * have. It guards the rule, not the result.
 *
 *   node tests/a234-a-phone-can-reach-pricing.test.mjs
 */
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const html = readFileSync(join(ROOT, 'website', 'index.html'), 'utf8');

let pass = 0, fail = 0;
const ok = (name, cond, extra = '') => {
  if (cond) { pass++; console.log(`ok   ${name}`); }
  else { fail++; console.log(`FAIL ${name}${extra ? `\n       ${extra}` : ''}`); }
};

/** EVERY phone-width media block, brace-matched — not a line range, which
 *  rots the moment somebody adds a rule.
 *
 *  The first version of this returned only the narrowest ONE, and index.html
 *  has TWO `@media (max-width:620px)` blocks. It confidently handed back a
 *  60-character block about video padding and reported "no hiding rule
 *  found" against a file that plainly has one. An extractor that finds *a*
 *  block and stops is the same shape as a checker that skips a case: it
 *  reports an absence it never looked for. */
function phoneBlocks(src, maxWidth = 700) {
  const out = [];
  for (const hit of src.matchAll(/@media\s*\(max-width:\s*(\d+)px\s*\)\s*\{/g)) {
    const width = Number(hit[1]);
    if (width > maxWidth) continue;
    let i = hit.index + hit[0].length, depth = 1;
    while (i < src.length && depth > 0) {
      if (src[i] === '{') depth++;
      else if (src[i] === '}') depth--;
      i++;
    }
    out.push({ width, body: src.slice(hit.index + hit[0].length, i - 1) });
  }
  return out;
}

const HIDE_RULE = /nav\s+a[^{};]*\{\s*display\s*:\s*none[^}]*\}/;

/** The phone block that actually carries the nav-hiding rule. */
function hidingBlock(src) {
  return phoneBlocks(src).find((b) => HIDE_RULE.test(b.body)) || null;
}

const blocks = phoneBlocks(html);
ok('index.html has phone media queries', blocks.length > 0,
   'none found — the detector is matching nothing and every check below is vacuous');
console.log(`     ${blocks.length} phone block(s): ${blocks.map((b) => `max-width:${b.width}px (${b.body.length} chars)`).join(', ')}`);

const block = hidingBlock(html);

ok('one of them hides nav links', !!block,
   'no phone block contains a `nav a ... {display:none}` rule — this test is ' +
   'now asserting nothing about a header that may since have been rebuilt');

if (block) {
  console.log(`\n     the hiding rule is in @media (max-width:${block.width}px)\n`);
  const hideRule = block.body.match(HIDE_RULE)[0];

  {
    const selector = hideRule.slice(0, hideRule.indexOf('{'));

    // The Pricing anchor must be exempted. Either it carries a class the
    // selector excludes, or it is not matched at all.
    const pricingTag = (html.match(/<a[^>]*href="#pricing"[^>]*>/) || [''])[0];
    ok('there is a Pricing link in the header', /href="#pricing"/.test(pricingTag),
       'no #pricing anchor — the page has changed shape');

    const exempted = [...selector.matchAll(/:not\(\.([A-Za-z0-9_-]+)\)/g)].map((m) => m[1]);
    const carried = exempted.filter((c) => new RegExp(`class="[^"]*\\b${c}\\b`).test(pricingTag));

    ok('and the phone rule exempts it', carried.length > 0,
       `the hiding selector is\n         ${selector.trim()}\n       ` +
       `and the Pricing anchor is\n         ${pricingTag}\n       ` +
       `so Pricing is hidden at ${block.width}px and there is no menu button ` +
       `to reach it. Most visitors are on a phone.`);

    // And the attribute-based exemptions must still be there: the language
    // links are anchors too, and hiding them once left "EN ·  · ".
    ok('the language links are still exempt', /:not\(\[data-lang\]\)/.test(selector),
       `ES and FR are anchors in the same nav; without this they vanish and ` +
       `the picker reads "EN . ." — a bug this file's own comment records`);
  }
}

/* ---------------------------------------------------------------- teeth */

const BAIT_BROKEN = `@media (max-width:620px){
  nav a:not(.btn-line):not([data-lang]){display:none}
}`;
const BAIT_FIXED = `@media (max-width:620px){
  nav a:not(.btn-line):not([data-lang]):not(.nav-keep){display:none}
}`;
const selOf = (s) => {
  const r = hidingBlock(s).body.match(HIDE_RULE)[0];
  return r.slice(0, r.indexOf('{'));
};
const anchorWithKeep = '<a href="#pricing" class="nav-keep" data-t="navPricing">Pricing</a>';
const anchorPlain    = '<a href="#pricing" data-t="navPricing">Pricing</a>';
const exemptsIt = (css, tag) =>
  [...selOf(css).matchAll(/:not\(\.([A-Za-z0-9_-]+)\)/g)]
    .some((m) => new RegExp(`class="[^"]*\\b${m[1]}\\b`).test(tag));

ok('teeth: the check fires on the rule as it was', exemptsIt(BAIT_BROKEN, anchorPlain) === false);
ok('teeth: and passes on the rule as it is', exemptsIt(BAIT_FIXED, anchorWithKeep) === true);
ok('teeth: an exemption class the anchor does not carry is not enough',
   exemptsIt(BAIT_FIXED, anchorPlain) === false,
   'exempting .nav-keep in the CSS while the anchor lacks the class would pass');
// The bug this finder had: two blocks at the same width, the rule in the
// second. It must find the one that HAS the rule, not the first it meets.
ok('teeth: the finder skips a phone block without the rule',
   hidingBlock('@media (max-width:620px){.demo{padding:0}}' +
               '@media (max-width:620px){nav a:not(.x){display:none}}') !== null);
ok('teeth: and ignores a desktop-width media query',
   phoneBlocks('@media (max-width:1200px){nav a{display:none}}').length === 0);

console.log(`\n  ${pass} passed, ${fail} failed\n`);
process.exit(fail ? 1 : 0);
